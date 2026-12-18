// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {Vm} from "forge-std/Vm.sol";
import {console2} from "forge-std/console2.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {ICleartextACL, ACL_ADDRESS} from "@fhevm/forge/_host/ForgeFhevmDeploy.sol";
import {ebool, euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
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

    function _allowedB(ebool h, address who) internal view returns (bool) {
        return ICleartextACL(ACL_ADDRESS).isAllowed(ebool.unwrap(h), who);
    }

    function _payTo(Account memory a, address to, uint64 amt) internal returns (uint256 id) {
        (externalEuint64 h, bytes memory p) = encryptUint64(amt, address(vault), a.addr);
        vm.prank(a.addr);
        id = vault.pay(to, h, p, MEMO);
    }

    function _balance(address who, uint256 key) internal returns (uint64) {
        return decrypt(token.confidentialBalanceOf(who), address(token), key);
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

    // freeze after a cap refusal
    function test_freezeBlocksLaterInCapPayment() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 101);
        uint256 id = _pay(agent, 10);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 0);
        assertEq(_balance(merchant.addr, merchant.key), 0);
        assertEq(decrypt(_remaining(agent.addr), address(vault), agent.key), 100);
    }

    function test_freezeIsPerMerchant() public {
        _setAgent(agent, 100, UNTIL);
        vm.prank(company.addr);
        vault.allowRecipient(agent.addr, stranger.addr);
        _pay(agent, 101);
        uint256 id = _payTo(agent, stranger.addr, 10);
        assertEq(decrypt(_t(id), address(vault), stranger.key), 10);
    }

    function test_freezeIsPerAgent() public {
        _setAgent(agent, 100, UNTIL);
        _setAgent(agent2, 100, UNTIL);
        _pay(agent, 101);
        uint256 id = _pay(agent2, 10);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 10);
    }

    function test_underfundedPaymentFreezes() public {
        _setAgent(agent, 5000, UNTIL);
        uint256 id1 = _pay(agent, 2000); // vault holds 1000, token moves 0
        assertEq(decrypt(_t(id1), address(vault), agent.key), 0);
        assertTrue(decrypt(vault.frozenOf(agent.addr, merchant.addr), address(vault), agent.key));
        assertTrue(decrypt(vault.frozenOf(agent.addr, merchant.addr), address(vault), company.key));
        token.mint(address(vault), 5000);
        uint256 id2 = _pay(agent, 500); // in cap and funded, still frozen
        assertEq(decrypt(_t(id2), address(vault), merchant.key), 0);
        assertEq(_balance(merchant.addr, merchant.key), 0);
    }

    function test_setAgentClearsAllMerchants() public {
        _setAgent(agent, 100, UNTIL);
        vm.startPrank(company.addr);
        vault.allowRecipient(agent.addr, stranger.addr);
        vm.stopPrank();
        _pay(agent, 101);
        _payTo(agent, stranger.addr, 101);
        _setAgent(agent, 100, UNTIL);
        uint256 id1 = _pay(agent, 10);
        uint256 id2 = _payTo(agent, stranger.addr, 10);
        assertEq(decrypt(_t(id1), address(vault), merchant.key), 10);
        assertEq(decrypt(_t(id2), address(vault), stranger.key), 10);
    }

    function test_setAgentIsPerAgent() public {
        _setAgent(agent, 100, UNTIL);
        _setAgent(agent2, 100, UNTIL);
        _pay(agent, 101);
        _pay(agent2, 101);
        _setAgent(agent, 100, UNTIL);
        assertEq(ebool.unwrap(vault.frozenOf(agent.addr, merchant.addr)), bytes32(0));
        assertTrue(decrypt(vault.frozenOf(agent2.addr, merchant.addr), address(vault), agent2.key));
        uint256 id = _pay(agent2, 10);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 0);
    }

    function test_oldEpochFlagNotHonoured() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 101);
        ebool stale = vault.frozenOf(agent.addr, merchant.addr);
        _setAgent(agent, 100, UNTIL);
        assertEq(ebool.unwrap(vault.frozenOf(agent.addr, merchant.addr)), bytes32(0));
        uint256 id = _pay(agent, 10);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 10);
        assertTrue(decrypt(stale, address(vault), agent.key)); // the old handle itself is unchanged
    }

    function test_frozenStaysFrozenAcrossZeroPay() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 101);
        _pay(agent, 0);
        assertTrue(decrypt(vault.frozenOf(agent.addr, merchant.addr), address(vault), agent.key));
        uint256 id = _pay(agent, 10);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 0);
    }

    function test_freezeWorksAgainInNewEpoch() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 101);
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 101);
        assertTrue(decrypt(vault.frozenOf(agent.addr, merchant.addr), address(vault), agent.key));
        uint256 id = _pay(agent, 10);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 0);
    }

    function test_zeroAmountDoesNotFreeze() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 0);
        uint256 id = _pay(agent, 10);
        assertEq(decrypt(_t(id), address(vault), merchant.key), 10);
    }

    function test_freezeFlagAcl() public {
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 101);
        ebool f = vault.frozenOf(agent.addr, merchant.addr);
        assertFalse(_allowedB(f, merchant.addr));
        assertTrue(_allowedB(f, company.addr));
        assertTrue(_allowedB(f, agent.addr));
        assertFalse(_allowedB(f, stranger.addr));
        assertTrue(decrypt(f, address(vault), agent.key));
    }

    function test_remainingDecrementsOnlyByWhatMoved() public {
        assertEq(euint64.unwrap(_remaining(agent.addr)), bytes32(0));
        assertEq(ebool.unwrap(vault.frozenOf(agent.addr, merchant.addr)), bytes32(0));
        _setAgent(agent, 100, UNTIL);
        _pay(agent, 60);
        _pay(agent, 50); // over cap, refused and freezes
        _pay(agent, 10); // frozen, moves 0
        assertEq(decrypt(_remaining(agent.addr), address(vault), agent.key), 40);
        assertEq(_balance(merchant.addr, merchant.key), 60);
    }

    // two-step ownership
    function test_transferOwnershipOnlyOwner() public {
        vm.prank(stranger.addr);
        vm.expectRevert(SpendVault.NotOwner.selector);
        vault.transferOwnership(stranger.addr);
    }

    function test_acceptOwnershipOnlyPending() public {
        vm.expectRevert(SpendVault.NotPendingOwner.selector);
        vm.prank(stranger.addr);
        vault.acceptOwnership();
        vm.prank(company.addr);
        vault.transferOwnership(agent2.addr);
        vm.expectRevert(SpendVault.NotPendingOwner.selector);
        vm.prank(stranger.addr);
        vault.acceptOwnership();
    }

    function test_ownershipTransferFlow() public {
        vm.expectEmit(true, true, false, false, address(vault));
        emit SpendVault.OwnershipTransferStarted(company.addr, agent2.addr);
        vm.prank(company.addr);
        vault.transferOwnership(agent2.addr);
        assertEq(vault.pendingOwner(), agent2.addr);
        assertEq(vault.owner(), company.addr);
        vm.expectEmit(true, true, false, false, address(vault));
        emit SpendVault.OwnershipTransferred(company.addr, agent2.addr);
        vm.prank(agent2.addr);
        vault.acceptOwnership();
        assertEq(vault.owner(), agent2.addr);
        assertEq(vault.pendingOwner(), address(0));
        vm.prank(company.addr);
        vm.expectRevert(SpendVault.NotOwner.selector);
        vault.revokeAgent(agent.addr);
        vm.prank(agent2.addr);
        vault.revokeAgent(agent.addr);
    }

    function test_transferToZeroCancels() public {
        vm.startPrank(company.addr);
        vault.transferOwnership(agent2.addr);
        vault.transferOwnership(address(0));
        vm.stopPrank();
        assertEq(vault.pendingOwner(), address(0));
        vm.prank(agent2.addr);
        vm.expectRevert(SpendVault.NotPendingOwner.selector);
        vault.acceptOwnership();
    }

    function test_ownershipAclOldHandlesNotRegranted() public {
        _setAgent(agent, 100, UNTIL);
        euint64 before = _remaining(agent.addr);
        vm.prank(company.addr);
        vault.transferOwnership(stranger.addr);
        vm.prank(stranger.addr);
        vault.acceptOwnership();
        assertTrue(_allowed(before, company.addr));
        assertFalse(_allowed(before, stranger.addr));
        _pay(agent, 10); // new write grants the new owner
        euint64 afterPay = _remaining(agent.addr);
        assertTrue(_allowed(afterPay, stranger.addr));
        assertFalse(_allowed(afterPay, company.addr));
    }

    // HCU of vault.pay on the local @fhevm/forge stack. The token is the mock, so the numbers cover the vault plus
    // the mock transfer, not the real cUSDCMock transfer. Protocol caps: 20M per transaction, 5M depth.
    function _payHCU(Account memory a, uint64 amt) internal returns (FhevmHCUMeter memory m) {
        (externalEuint64 h, bytes memory p) = encryptUint64(amt, address(vault), a.addr);
        resetHCU();
        vm.prank(a.addr);
        vault.pay(merchant.addr, h, p, MEMO);
        m = lastHCU();
    }

    function test_payHCU() public {
        _setAgent(agent, 100, UNTIL);
        FhevmHCUMeter memory first = _payHCU(agent, 10); // first pay to this merchant in the epoch
        FhevmHCUMeter memory inCap = _payHCU(agent, 10);
        FhevmHCUMeter memory overCap = _payHCU(agent, 500); // refused, freezes the pair
        FhevmHCUMeter memory frozen = _payHCU(agent, 10); // in cap, but frozen
        console2.log("HCU tx/depth first-in-cap", first.transaction, first.maxHandle);
        console2.log("HCU tx/depth in-cap", inCap.transaction, inCap.maxHandle);
        console2.log("HCU tx/depth over-cap", overCap.transaction, overCap.maxHandle);
        console2.log("HCU tx/depth frozen", frozen.transaction, frozen.maxHandle);
        FhevmHCUMeter[4] memory all = [first, inCap, overCap, frozen];
        for (uint256 i = 0; i < 4; i++) {
            assertGt(all[i].transaction, 0);
            assertLt(all[i].transaction, 20_000_000);
            assertLt(all[i].maxHandle, 5_000_000);
        }
    }
}
