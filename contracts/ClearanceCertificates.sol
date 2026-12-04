// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Clearance certificates, on Hedera.
///
/// The badge on a blockpage reads this contract live and stops showing the moment
/// a certificate is revoked. That is the whole point: the badge is not an image
/// somebody uploaded, it is a read of state that the holder can end in one
/// transaction.
///
/// Design decisions, each of which is a constraint somebody imposed:
///
///  - **The certificate is bound to an account, not to a listing.** Brandon's
///    split gives one agent one binding proof, so the key is the Hedera account
///    and a second issuance for the same account replaces the first rather than
///    accumulating. There is no way to hold a stale badge next to a fresh one.
///
///  - **Revocation is an event and a state change, in that order.** A reader that
///    is watching the topic sees it; a reader that only asks the contract sees the
///    same answer. Neither depends on the other.
///
///  - **The finding is a commitment, not the finding.** What goes on chain is a
///    hash of the report and the commit the probes ran at, so the evidence stays
///    where it was written and the chain carries only the claim that it existed
///    and has not changed.
///
///  - **Nobody but the issuer can issue or revoke.** The issuer is set at
///    deployment and can be handed over once, so the key that signs certificates
///    can be moved off a laptop without redeploying.
contract ClearanceCertificates {
    struct Certificate {
        bytes32 finding; // keccak256 of the report, so the evidence stays off chain
        bytes32 evidenceCommit; // the commit the probes ran against
        uint8 version; // which version of the probe set produced it
        uint8 level; // severity: 1 low, 2 medium, 3 high
        uint64 issuedAt;
        bool revoked;
    }

    /// Who may issue and revoke. Handed over once, then frozen.
    address public issuer;
    bool public issuerHandedOver;

    /// One certificate per account. A re-issue replaces, it does not stack.
    mapping(bytes32 => Certificate) private certificates;

    /// The accounts that currently hold a live certificate, for enumeration.
    bytes32[] private holders;

    event Issued(
        bytes32 indexed account,
        bytes32 finding,
        bytes32 evidenceCommit,
        uint8 version,
        uint8 level,
        uint64 issuedAt
    );
    event Revoked(bytes32 indexed account, string reason, uint64 revokedAt);
    event IssuerHandedOver(address from, address to);

    modifier onlyIssuer() {
        require(msg.sender == issuer, "not the issuer");
        _;
    }

    constructor() {
        issuer = msg.sender;
    }

    /// Issue or replace the certificate for an account.
    function issue(
        bytes32 account,
        bytes32 finding,
        bytes32 evidenceCommit,
        uint8 version,
        uint8 level
    ) external onlyIssuer {
        require(account != bytes32(0), "no account");
        require(finding != bytes32(0), "no finding");
        require(level >= 1 && level <= 3, "level out of range");

        Certificate storage c = certificates[account];
        if (c.issuedAt == 0) {
            holders.push(account);
        }

        certificates[account] = Certificate({
            finding: finding,
            evidenceCommit: evidenceCommit,
            version: version,
            level: level,
            issuedAt: uint64(block.timestamp),
            revoked: false
        });

        emit Issued(account, finding, evidenceCommit, version, level, uint64(block.timestamp));
    }

    /// Revoke. One call, and the badge stops showing on the next read.
    ///
    /// The record is kept rather than deleted, because a revocation is itself a
    /// fact worth reading: a badge that vanishes with no trace is indistinguishable
    /// from one that was never issued.
    function revoke(bytes32 account, string calldata reason) external onlyIssuer {
        Certificate storage c = certificates[account];
        require(c.issuedAt != 0, "nothing to revoke");
        require(!c.revoked, "already revoked");

        c.revoked = true;
        emit Revoked(account, reason, uint64(block.timestamp));
    }

    /// What a badge reads. Returns live: false when revoked or never issued, so a
    /// reader cannot mistake absence for a pass.
    function read(bytes32 account)
        external
        view
        returns (
            bool live,
            bytes32 finding,
            bytes32 evidenceCommit,
            uint8 version,
            uint8 level,
            uint64 issuedAt
        )
    {
        Certificate storage c = certificates[account];
        live = c.issuedAt != 0 && !c.revoked;
        return (live, c.finding, c.evidenceCommit, c.version, c.level, c.issuedAt);
    }

    /// How many accounts currently hold a live certificate.
    function liveCount() external view returns (uint256 count) {
        for (uint256 i = 0; i < holders.length; i++) {
            Certificate storage c = certificates[holders[i]];
            if (c.issuedAt != 0 && !c.revoked) count++;
        }
    }

    /// Hand the issuer role to another key, once.
    function handOverIssuer(address to) external onlyIssuer {
        require(!issuerHandedOver, "already handed over");
        require(to != address(0), "no address");
        issuerHandedOver = true;
        emit IssuerHandedOver(issuer, to);
        issuer = to;
    }
}
