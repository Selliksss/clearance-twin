// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ClearanceCertificates} from "../contracts/ClearanceCertificates.sol";

/// The whole point of this contract is a badge that stops showing the moment a
/// certificate is revoked, so every test here is about what a reader sees.
///
/// The negative cases carry the weight: absence must not read as a pass, a
/// revocation must not read as "never issued", and nobody but the issuer may
/// write. A badge that lies is worse than no badge.
contract ClearanceCertificatesTest is Test {
    ClearanceCertificates certs;

    address issuer = address(this);
    address other = address(0xBEEF);
    bytes32 constant AGENT = bytes32(uint256(0x1234));
    bytes32 constant FINDING = keccak256("report-v1");
    bytes32 constant COMMIT = keccak256("abc1234");

    function setUp() public {
        certs = new ClearanceCertificates();
    }

    // ---------------------------------------------------------------- issuing

    function test_issuer_is_the_deployer() public view {
        assertEq(certs.issuer(), issuer);
    }

    function test_an_account_with_no_certificate_reads_not_live() public view {
        (bool live,,,,,) = certs.read(AGENT);
        assertFalse(live, "absence must not read as a pass");
    }

    function test_issue_makes_the_badge_show() public {
        certs.issue(AGENT, FINDING, COMMIT, 1, 2);

        (bool live, bytes32 finding, bytes32 commit, uint8 version, uint8 level, uint64 issuedAt) =
            certs.read(AGENT);

        assertTrue(live, "the badge shows after issuing");
        assertEq(finding, FINDING);
        assertEq(commit, COMMIT);
        assertEq(version, 1);
        assertEq(level, 2);
        assertGt(issuedAt, 0);
    }

    function test_issue_emits_the_event_a_watcher_reads() public {
        // A watcher on the topic needs the event to carry the account and the
        // commitment. Declared here with the same signature so the topic hash
        // matches what the contract emits.
        vm.expectEmit(true, false, false, true, address(certs));
        emit Issued(AGENT, FINDING, COMMIT, 1, 2, uint64(block.timestamp));
        certs.issue(AGENT, FINDING, COMMIT, 1, 2);
    }

    event Issued(
        bytes32 indexed account,
        bytes32 finding,
        bytes32 evidenceCommit,
        uint8 version,
        uint8 level,
        uint64 issuedAt
    );

    // -------------------------------------------------------------- revoking

    function test_revoke_stops_the_badge_immediately() public {
        certs.issue(AGENT, FINDING, COMMIT, 1, 2);
        (bool beforeRevoke,,,,,) = certs.read(AGENT);
        assertTrue(beforeRevoke);

        certs.revoke(AGENT, "fixed in 0.4.1");

        (bool afterRevoke,,,,,) = certs.read(AGENT);
        assertFalse(afterRevoke, "the badge must stop on the next read");
    }

    function test_a_revoked_certificate_is_not_the_same_as_never_issued() public {
        certs.issue(AGENT, FINDING, COMMIT, 1, 2);
        certs.revoke(AGENT, "fixed");

        (bool live,,,,, uint64 issuedAt) = certs.read(AGENT);
        assertFalse(live);
        // The record is kept, so a reader can tell "was revoked" from "never was".
        assertGt(issuedAt, 0, "a revocation must leave a trace");
    }

    function test_cannot_revoke_twice() public {
        certs.issue(AGENT, FINDING, COMMIT, 1, 2);
        certs.revoke(AGENT, "first");
        vm.expectRevert("already revoked");
        certs.revoke(AGENT, "second");
    }

    function test_cannot_revoke_what_was_never_issued() public {
        vm.expectRevert("nothing to revoke");
        certs.revoke(AGENT, "why");
    }

    // -------------------------------------------------------------- replacing

    function test_reissue_replaces_rather_than_stacks() public {
        certs.issue(AGENT, FINDING, COMMIT, 1, 1);
        certs.issue(AGENT, keccak256("report-v2"), COMMIT, 2, 3);

        (, bytes32 finding,, uint8 version, uint8 level,) = certs.read(AGENT);
        assertEq(finding, keccak256("report-v2"), "one agent, one binding proof");
        assertEq(version, 2);
        assertEq(level, 3);
        assertEq(certs.liveCount(), 1, "a replacement is not a second certificate");
    }

    function test_reissue_after_revoke_brings_the_badge_back() public {
        certs.issue(AGENT, FINDING, COMMIT, 1, 2);
        certs.revoke(AGENT, "regression");
        certs.issue(AGENT, keccak256("report-v2"), COMMIT, 2, 2);

        (bool live,,,,,) = certs.read(AGENT);
        assertTrue(live, "a fixed platform can be certified again");
    }

    // ---------------------------------------------------------------- access

    function test_only_the_issuer_can_issue() public {
        vm.prank(other);
        vm.expectRevert("not the issuer");
        certs.issue(AGENT, FINDING, COMMIT, 1, 2);
    }

    function test_only_the_issuer_can_revoke() public {
        certs.issue(AGENT, FINDING, COMMIT, 1, 2);
        vm.prank(other);
        vm.expectRevert("not the issuer");
        certs.revoke(AGENT, "no");
    }

    function test_the_issuer_role_can_be_handed_over_once() public {
        certs.handOverIssuer(other);
        assertEq(certs.issuer(), other);
        assertTrue(certs.issuerHandedOver());

        // The old key is no longer the issuer, so it is refused on that ground
        // before the one-time check is even reached. Both are correct refusals;
        // the test has to ask from the right caller to see the second one.
        vm.expectRevert("not the issuer");
        certs.handOverIssuer(address(0xCAFE));

        // The new issuer is the one who meets the one-time guard.
        vm.prank(other);
        vm.expectRevert("already handed over");
        certs.handOverIssuer(address(0xCAFE));
    }

    // ---------------------------------------------------------- input checks

    function test_level_must_be_in_range() public {
        vm.expectRevert("level out of range");
        certs.issue(AGENT, FINDING, COMMIT, 1, 0);

        vm.expectRevert("level out of range");
        certs.issue(AGENT, FINDING, COMMIT, 1, 4);
    }

    function test_cannot_issue_for_the_zero_account() public {
        vm.expectRevert("no account");
        certs.issue(bytes32(0), FINDING, COMMIT, 1, 2);
    }

    function test_cannot_issue_with_no_finding() public {
        vm.expectRevert("no finding");
        certs.issue(AGENT, bytes32(0), COMMIT, 1, 2);
    }

    // -------------------------------------------------------------- counting

    function test_live_count_tracks_issue_and_revoke() public {
        bytes32 a = bytes32(uint256(1));
        bytes32 b = bytes32(uint256(2));
        bytes32 c = bytes32(uint256(3));

        certs.issue(a, FINDING, COMMIT, 1, 1);
        certs.issue(b, FINDING, COMMIT, 1, 2);
        certs.issue(c, FINDING, COMMIT, 1, 3);
        assertEq(certs.liveCount(), 3);

        certs.revoke(b, "fixed");
        assertEq(certs.liveCount(), 2, "a revoked certificate is not live");
    }
}
