// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @notice Limited-spender vault over a confidential ERC-7984 token. The company funds it; each agent has an
/// encrypted cumulative `remaining`. An over-cap payment transfers 0 and does not revert, so reverts cannot be
/// used to probe the cap. Each agent may only pay recipients the owner allowlisted, so a hijacked agent cannot
/// send its budget to a wallet of its own choosing. Unaudited.
contract SpendVault is ZamaBscConfig {
    struct Agent {
        uint48 until;
        bool active;
        uint64 epoch;
        euint64 remaining;
    }

    struct Freeze {
        uint64 epoch;
        ebool flag;
    }

    struct Payment {
        address agent;
        address merchant;
        euint64 transferred;
        bytes32 memo;
        uint64 blockNumber;
    }

    IERC7984 public immutable token;
    address public owner;
    address public pendingOwner;

    mapping(address => Agent) private _agents;
    mapping(address => mapping(address => Freeze)) private _frozen;
    Payment[] private _payments;
    mapping(address => uint256[]) private _byMerchant;
    mapping(address => uint256[]) private _byAgent;
    mapping(address => mapping(address => bool)) public isAllowedRecipient;

    event AgentSet(address indexed agent, uint48 until, euint64 remaining);
    event AgentRevoked(address indexed agent);
    event RecipientAllowed(address indexed agent, address indexed recipient);
    event RecipientRevoked(address indexed agent, address indexed recipient);
    event Paid(
        uint256 indexed paymentId,
        address indexed agent,
        address indexed merchant,
        euint64 transferred,
        bytes32 memo
    );

    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error NotPendingOwner();
    error AgentNotActive();
    error AgentExpired();
    error BadRecipient();
    error RecipientNotAllowed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(IERC7984 token_, address owner_) {
        token = token_;
        owner = owner_;
    }

    /// @notice Starts a two-step ownership transfer. `address(0)` cancels a pending transfer.
    /// @dev Handles granted earlier stay readable by the old owner. The new owner gets access through later
    /// writes (pay, setAgent) and `allowOwnerBalance`; old handles are not re-granted.
    function transferOwnership(address newOwner) external onlyOwner {
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotPendingOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    /// @dev Replaces (does not add to) `remaining`. Bumps the epoch, which clears all of this agent's freezes.
    function setAgent(address agent, externalEuint64 limit, bytes calldata proof, uint48 until) external onlyOwner {
        euint64 r = FHE.fromExternal(limit, proof);
        FHE.allowThis(r);
        FHE.allow(r, owner);
        FHE.allow(r, agent);
        _agents[agent] = Agent({until: until, active: true, epoch: _agents[agent].epoch + 1, remaining: r});
        emit AgentSet(agent, until, r);
    }

    function revokeAgent(address agent) external onlyOwner {
        _agents[agent].active = false;
        emit AgentRevoked(agent);
    }

    /// @dev Cleartext on purpose: recipients are public anyway, and a cleartext check reverts before any FHE work.
    function allowRecipient(address agent, address recipient) external onlyOwner {
        if (recipient == address(0) || recipient == agent) revert BadRecipient();
        isAllowedRecipient[agent][recipient] = true;
        emit RecipientAllowed(agent, recipient);
    }

    function revokeRecipient(address agent, address recipient) external onlyOwner {
        isAllowedRecipient[agent][recipient] = false;
        emit RecipientRevoked(agent, recipient);
    }

    function pay(address merchant, externalEuint64 amount, bytes calldata proof, bytes32 memo)
        external
        returns (uint256 paymentId)
    {
        Agent storage ag = _agents[msg.sender];
        if (!ag.active) revert AgentNotActive();
        if (block.timestamp > ag.until) revert AgentExpired();
        if (!isAllowedRecipient[msg.sender][merchant]) revert RecipientNotAllowed();

        euint64 t;
        {
            euint64 a = FHE.fromExternal(amount, proof);
            Freeze storage fz = _frozen[msg.sender][merchant];
            // a stale epoch or an uninitialized (bytes32 0) flag is read as false by FHE
            ebool fr = fz.epoch == ag.epoch ? fz.flag : ebool.wrap(0);
            euint64 send = FHE.select(FHE.and(FHE.le(a, ag.remaining), FHE.not(fr)), a, FHE.asEuint64(0));
            FHE.allowTransient(send, address(token));
            t = token.confidentialTransfer(merchant, send);

            // freeze when a non-zero request moved nothing (over cap or underfunded vault)
            ebool nf = FHE.or(fr, FHE.and(FHE.ne(a, 0), FHE.eq(t, 0)));
            FHE.allowThis(nf);
            FHE.allow(nf, owner);
            FHE.allow(nf, msg.sender);
            fz.epoch = ag.epoch;
            fz.flag = nf;
        }

        euint64 rem = FHE.sub(ag.remaining, t);
        FHE.allowThis(rem);
        FHE.allow(rem, owner);
        FHE.allow(rem, msg.sender);
        ag.remaining = rem;

        FHE.allow(t, msg.sender);
        FHE.allow(t, owner);
        FHE.allow(t, merchant);

        paymentId = _payments.length;
        _payments.push(Payment(msg.sender, merchant, t, memo, uint64(block.number)));
        _byMerchant[merchant].push(paymentId);
        _byAgent[msg.sender].push(paymentId);
        emit Paid(paymentId, msg.sender, merchant, t, memo);
    }

    function withdraw(address to, externalEuint64 amount, bytes calldata proof) external onlyOwner {
        euint64 a = FHE.fromExternal(amount, proof);
        FHE.allowTransient(a, address(token));
        token.confidentialTransfer(to, a);
    }

    /// @dev Grants the owner the current balance handle. Each transfer makes a new handle, so re-call after changes.
    function allowOwnerBalance() external onlyOwner {
        FHE.allow(token.confidentialBalanceOf(address(this)), owner);
    }

    function agentInfo(address agent) external view returns (uint48 until, bool active, euint64 remaining) {
        Agent storage ag = _agents[agent];
        return (ag.until, ag.active, ag.remaining);
    }

    /// @dev A zero handle means the pair was never frozen in the current epoch. Readable by the owner and the agent only.
    function frozenOf(address agent, address merchant) external view returns (ebool) {
        Freeze storage fz = _frozen[agent][merchant];
        return fz.epoch == _agents[agent].epoch ? fz.flag : ebool.wrap(0);
    }

    function payment(uint256 id) external view returns (Payment memory) {
        return _payments[id];
    }

    function paymentsOf(address merchant) external view returns (uint256[] memory) {
        return _byMerchant[merchant];
    }

    function paymentsBy(address agent) external view returns (uint256[] memory) {
        return _byAgent[agent];
    }
}
