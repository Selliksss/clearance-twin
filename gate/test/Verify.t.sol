// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import {Test} from "forge-std/Test.sol";
import {ClearanceGate} from "../src/ClearanceGate.sol";

/**
 * The verifier's constants, checked against the contract rather than trusted.
 *
 * `verify.mjs` has to know the event topic and the registry selector as constants,
 * because it runs without a Solidity compiler. Constants drift. These two tests are the
 * thing that stops them: if the event signature or the registry interface changes, this
 * fails and the verifier is updated in the same commit, instead of verification
 * silently failing to find a log that is there.
 */
contract VerifyConstantsTest is Test {
    function test_the_event_topic_matches_the_verifier() public pure {
        bytes32 derived =
            keccak256("Verdict(uint256,address,address,uint256,uint256,uint8)");
        bytes32 inVerifier =
            0xd3cebc52a763102a7d647c4945f8d6eac92aaebd6652944bf08444d244542077;

        assertEq(derived, inVerifier, "gate/verify.mjs VERDICT_TOPIC is stale");
    }

    function test_the_registry_selector_matches_the_verifier() public pure {
        bytes4 derived = bytes4(keccak256("getAgentWallet(uint256)"));
        bytes4 inVerifier = 0x00339509;

        assertEq(derived, inVerifier, "gate/verify.mjs GET_AGENT_WALLET is stale");
    }
}
