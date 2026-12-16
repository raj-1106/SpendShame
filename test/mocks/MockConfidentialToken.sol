// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @dev Test stand-in for the registry cUSDCMock (not the real token). Models the semantics SpendVault relies
/// on: caller must be ACL-allowed on `amount`; transfer clamps to 0 when underfunded (OZ tryDecrease); the
/// returned handle is allowed to from and to. The real token is covered by the chain-97 e2e, not by forge.
contract MockConfidentialToken is ZamaBscConfig {
    mapping(address => euint64) private _bal;

    function mint(address to, uint64 amount) external {
        euint64 b = FHE.add(_bal[to], FHE.asEuint64(amount));
        FHE.allowThis(b);
        FHE.allow(b, to);
        _bal[to] = b;
    }

    function confidentialBalanceOf(address a) external view returns (euint64) {
        return _bal[a];
    }

    function confidentialTransfer(address to, euint64 amount) external returns (euint64 t) {
        require(FHE.isSenderAllowed(amount), "amount not allowed");
        euint64 fromBal = _bal[msg.sender];
        t = FHE.select(FHE.le(amount, fromBal), amount, FHE.asEuint64(0));
        euint64 nf = FHE.sub(fromBal, t);
        euint64 nt = FHE.add(_bal[to], t);
        FHE.allowThis(nf);
        FHE.allow(nf, msg.sender);
        FHE.allowThis(nt);
        FHE.allow(nt, to);
        _bal[msg.sender] = nf;
        _bal[to] = nt;
        FHE.allowThis(t);
        FHE.allow(t, msg.sender);
        FHE.allow(t, to);
    }
}
