// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// A recover, small enough that the fixture needs no dependency to build.
///
/// It exists so `AgentRegistry` compiles and deploys, which is what lets the live
/// half run it. It is not hardened - no low-`s` check, no `v` bound beyond the one
/// `ecrecover` itself applies - and the fixture's point is the shape of a caller's
/// claim rather than the cryptography under it.
library ECDSA {
    function recover(bytes32 digest, bytes calldata signature) internal pure returns (address) {
        require(signature.length == 65, "signature must be 65 bytes");
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }
        if (v < 27) {
            v += 27;
        }
        return ecrecover(digest, v, r, s);
    }
}
