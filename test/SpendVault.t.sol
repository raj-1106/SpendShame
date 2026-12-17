// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {Vm} from "forge-std/Vm.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {ICleartextACL, ACL_ADDRESS} from "@fhevm/forge/_host/ForgeFhevmDeploy.sol";
import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {SpendVault} from "../contracts/SpendVault.sol";
import {MockConfidentialToken} from "./mocks/MockConfidentialToken.sol";

contract SpendVaultTest is TestFhevm {
    SpendVault vault;
    MockConfidentialToken token;
    Account company;
    Account agent;
    Account agent2;
    Account merchant;
    Account stranger;
    uint48 constant UNTIL = 2_000_000_000;
    bytes32 constant MEMO = keccak256("order-1");

    function setUp() public override {
        super.setUp();
        company = makeAccount("company");
        agent = makeAccount("agent");
        agent2 = makeAccount("agent2");
        merchant = makeAccount("merchant");
        stranger = makeAccount("stranger");
        token = new MockConfidentialToken();
        vault = new SpendVault(IERC7984(address(token)), company.addr);
        token.mint(address(vault), 1000);
        vm.warp(1_000_000_000);
    }

    // helpers
    function _setAgent(Account memory a, uint64 cap, uint48 until) internal {
        (externalEuint64 h, bytes memory p) = encryptUint64(cap, address(vault), company.addr);
        vm.prank(company.addr);
        vault.setAgent(a.addr, h, p, until);
        vm.prank(company.addr);
        vault.allowRecipient(a.addr, merchant.addr);
    }

    function _pay(Account memory a, uint64 amt) internal returns (uint256 id) {
        (externalEuint64 h, bytes memory p) = encryptUint64(amt, address(vault), a.addr);
        vm.prank(a.addr);
        id = vault.pay(merchant.addr, h, p, MEMO);
    }

    function _t(uint256 id) internal view returns (euint64) {
        return vault.payment(id).transferred;
    }

    function _remaining(address a) internal view returns (euint64 r) {
        (,, r) = vault.agentInfo(a);
    }

    function _allowed(euint64 h, address who) internal view returns (bool) {
        return ICleartextACL(ACL_ADDRESS).isAllowed(euint64.unwrap(h), who);
    }

    // payments
    function test_underCapPaymentMovesFunds() public {
        _setAgent(agent, 100, UNTIL);
        uint256 id = _pay(agent, 40);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 40);
        assertEq(decrypt(token.confidentialBalanceOf(merchant.addr), address(token), merchant.key), 40);
        assertEq(decrypt(_remaining(agent.addr), address(vault), agent.key), 60);
    }

    function test_overCapMovesZeroNoRevert() public {
        _setAgent(agent, 100, UNTIL);
        uint256 id = _pay(agent, 101);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 0);
        assertEq(decrypt(_t(id), address(vault), agent.key), 0);
        assertEq(decrypt(_remaining(agent.addr), address(vault), company.key), 100);
    }

    function test_cumulativeDecrement() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 30);
        _pay(agent, 30);
        uint256 id = _pay(agent, 41); // only 40 left
        assertEq(decrypt(_t(id), address(vault), merchant.key), 0);
        assertEq(decrypt(_remaining(agent.addr), address(vault), agent.key), 40);
    }

    function test_exactBoundary() public {
        _setAgent(agent, 100, UNTIL);
        uint256 id = _pay(agent, 100);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 100);
        assertEq(decrypt(_remaining(agent.addr), address(vault), company.key), 0);
    }

    function test_underfundedVaultMovesZeroRemainingUnchanged() public {
        _setAgent(agent, 5000, UNTIL); // cap above vault balance of 1000
        uint256 id = _pay(agent, 2000);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 0);
        assertEq(decrypt(_remaining(agent.addr), address(vault), agent.key), 5000);
    }

    // access control
    function test_expiredAgentReverts() public {
        _setAgent(agent, 100, UNTIL);
        vm.warp(UNTIL + 1);
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(vault), agent.addr);
        vm.prank(agent.addr);
        vm.expectRevert(SpendVault.AgentExpired.selector);
        vault.pay(merchant.addr, h, p, MEMO);
    }

    function test_revokedAgentReverts() public {
        _setAgent(agent, 100, UNTIL);
        vm.prank(company.addr);
        vault.revokeAgent(agent.addr);
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(vault), agent.addr);
        vm.prank(agent.addr);
        vm.expectRevert(SpendVault.AgentNotActive.selector);
        vault.pay(merchant.addr, h, p, MEMO);
    }

    function test_nonAgentReverts() public {
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(vault), stranger.addr);
        vm.prank(stranger.addr);
        vm.expectRevert(SpendVault.AgentNotActive.selector);
        vault.pay(merchant.addr, h, p, MEMO);
    }

    function test_ownerOnly() public {
        (externalEuint64 h, bytes memory p) = encryptUint64(1, address(vault), stranger.addr);
        vm.startPrank(stranger.addr);
        vm.expectRevert(SpendVault.NotOwner.selector);
        vault.setAgent(agent.addr, h, p, UNTIL);
        vm.expectRevert(SpendVault.NotOwner.selector);
        vault.revokeAgent(agent.addr);
        vm.expectRevert(SpendVault.NotOwner.selector);
        vault.withdraw(stranger.addr, h, p);
        vm.expectRevert(SpendVault.NotOwner.selector);
        vault.allowOwnerBalance();
        vm.stopPrank();
    }

    function test_proofBoundToSender() public {
        _setAgent(agent, 100, UNTIL);
        _setAgent(agent2, 100, UNTIL);
        (externalEuint64 h, bytes memory p) = encryptUint64(10, address(vault), agent.addr);
        vm.prank(agent2.addr); // agent2 replays agent's (handle, proof)
        vm.expectRevert();
        vault.pay(merchant.addr, h, p, MEMO);
    }

    // ACL
    function test_merchantCanDecryptTButNotRemaining() public {
        _setAgent(agent, 100, UNTIL);
        uint256 id = _pay(agent, 10);
        assertTrue(_allowed(_t(id), merchant.addr));
        assertFalse(_allowed(_remaining(agent.addr), merchant.addr));
    }

    function test_agentIsolationAndStranger() public {
        _setAgent(agent, 100, UNTIL);
        _setAgent(agent2, 100, UNTIL);
        uint256 id = _pay(agent, 10);
        assertFalse(_allowed(_remaining(agent.addr), agent2.addr));
        assertFalse(_allowed(_t(id), agent2.addr));
        assertFalse(_allowed(_t(id), stranger.addr));
        assertFalse(_allowed(_remaining(agent.addr), stranger.addr));
        vm.prank(company.addr);
        vault.allowOwnerBalance();
        euint64 bal = token.confidentialBalanceOf(address(vault));
        assertTrue(_allowed(bal, company.addr));
        assertFalse(_allowed(bal, stranger.addr));
        assertEq(decrypt(bal, address(token), company.key), 990);
    }

    // owner functions, events, index
    function test_withdraw() public {
        (externalEuint64 h, bytes memory p) = encryptUint64(300, address(vault), company.addr);
        vm.prank(company.addr);
        vault.withdraw(company.addr, h, p);
        assertEq(decrypt(token.confidentialBalanceOf(company.addr), address(token), company.key), 300);
    }

    function test_setAgentReplacesRemaining() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 30);
        _setAgent(agent, 50, UNTIL);
        assertEq(decrypt(_remaining(agent.addr), address(vault), agent.key), 50);
    }

    function test_paidEventOnSuccessAndZeroAndIndex() public {
        _setAgent(agent, 100, UNTIL);
        vm.recordLogs();
        _pay(agent, 10);
        _pay(agent, 500);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 paid;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter == address(vault) && logs[i].topics[0] == SpendVault.Paid.selector) paid++;
        }
        assertEq(paid, 2);
        uint256[] memory byM = vault.paymentsOf(merchant.addr);
        uint256[] memory byA = vault.paymentsBy(agent.addr);
        assertEq(byM.length, 2);
        assertEq(byA.length, 2);
        assertEq(byM[1], 1);
        SpendVault.Payment memory pm = vault.payment(1);
        assertEq(pm.agent, agent.addr);
        assertEq(pm.merchant, merchant.addr);
        assertEq(pm.memo, MEMO);
    }

    // recipient allowlist
    function test_unlistedRecipientReverts() public {
        _setAgent(agent, 100, UNTIL);
        (externalEuint64 h, bytes memory p) = encryptUint64(10, address(vault), agent.addr);
        vm.prank(agent.addr);
        vm.expectRevert(SpendVault.RecipientNotAllowed.selector);
        vault.pay(stranger.addr, h, p, MEMO);
    }

    function test_revokeRecipientIsInstant() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 10);
        vm.prank(company.addr);
        vault.revokeRecipient(agent.addr, merchant.addr);
        (externalEuint64 h, bytes memory p) = encryptUint64(10, address(vault), agent.addr);
        vm.prank(agent.addr);
        vm.expectRevert(SpendVault.RecipientNotAllowed.selector);
        vault.pay(merchant.addr, h, p, MEMO);
    }

    function test_allowlistIsPerAgent() public {
        _setAgent(agent, 100, UNTIL);
        _setAgent(agent2, 100, UNTIL);
        vm.prank(company.addr);
        vault.revokeRecipient(agent.addr, merchant.addr);
        assertFalse(vault.isAllowedRecipient(agent.addr, merchant.addr));
        assertTrue(vault.isAllowedRecipient(agent2.addr, merchant.addr));
        _pay(agent2, 10);
    }

    function test_allowlistOwnerOnlyAndBadRecipients() public {
        vm.prank(agent.addr);
        vm.expectRevert(SpendVault.NotOwner.selector);
        vault.allowRecipient(agent.addr, agent.addr);
        vm.prank(agent.addr);
        vm.expectRevert(SpendVault.NotOwner.selector);
        vault.revokeRecipient(agent.addr, merchant.addr);
        vm.startPrank(company.addr);
        vm.expectRevert(SpendVault.BadRecipient.selector);
        vault.allowRecipient(agent.addr, address(0));
        vm.expectRevert(SpendVault.BadRecipient.selector);
        vault.allowRecipient(agent.addr, agent.addr);
        vm.stopPrank();
    }
}
