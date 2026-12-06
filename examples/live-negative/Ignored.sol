// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// The negative control for the live half.
///
/// `declare` takes the same self-descriptive boolean `registerAgent` takes, and
/// `isHuman` reads back the very field it was written to - so the static read cannot
/// tell this contract from the one in `examples/agent-registry`, and Probe B asks the
/// same question about both.
///
/// The difference is what the reader answers with. Here it combines the declared value
/// with something the contract observed for itself, and an account with no code
/// answers `false` however it declared itself. A run against this must come back `OK`,
/// and if it ever comes back a finding, the live half has stopped measuring the target
/// and started repeating the static read.
contract Ignored {
    struct Entry {
        bool declared;
    }

    mapping(address => Entry) public entries;

    function declare(bool human) external {
        entries[msg.sender] = Entry({declared: human});
    }

    /// Reads what the caller declared, and does not hand it back as the answer.
    function isHuman(address account) external view returns (bool) {
        return entries[account].declared && account.code.length > 0;
    }
}
