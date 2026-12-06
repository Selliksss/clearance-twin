// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// The shape Probe J exists for.
///
/// J's finding is not "a function has no access control". That is a pattern match, and
/// every function without a modifier would trip it. J's finding is a **contradiction**:
/// the contract establishes an authority, consults it in one place, and does not consult
/// it in another place that writes the same kind of state. The contract knows how, and
/// does not do it here.
///
/// This is the shape behind the incident J was written after - `Settings.setBatchAddress`
/// on SubQuery, where a stranger made the attacker's helper the StakingManager and
/// RewardsDistributor, and 218M SQT left.
contract Registry {
    address public owner;
    mapping(uint8 => address) public moduleFor;
    mapping(address => bool) public allowlisted;
    uint256 public fee;

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "not the owner");
        _;
    }

    /// J reports this. The authority is consulted two functions above, and this one
    /// rewrites the module registry for any caller.
    function setModule(uint8 id, address module) external {
        moduleFor[id] = module;
    }

    /// J reports this as well: the same authority, consulted elsewhere, absent here.
    function setFee(uint256 newFee) external {
        fee = newFee;
    }

    /// J must not report this. The authority is consulted.
    function setOwner(address newOwner) external onlyOwner {
        owner = newOwner;
    }

    /// J must not report this. The authority is consulted.
    function setAllowlisted(address who, bool ok) external onlyOwner {
        allowlisted[who] = ok;
    }

    /// J must not report this: it writes nothing.
    function moduleOf(uint8 id) external view returns (address) {
        return moduleFor[id];
    }
}
