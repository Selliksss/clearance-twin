// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// The reference pair from SPEC.md section 3, reduced to the two functions the
/// consolidated report quotes.
///
/// This is the case the second relation in Probe A exists for. Both functions move
/// value to a party named in the caller's request. `tipPage` asks the registry who
/// that name refers to; `buyListing` takes the address it was handed. Neither carries
/// a guard, so a comparison of guards alone finds nothing here, and the defect is not
/// a missing check: it is that one path established who gets paid and the other let
/// the caller decide.
///
/// It lives in `examples/` rather than `fixtures/` on purpose. Probe A excludes test
/// and fixture directories, because a test carries a parameter name for the same
/// reason the code it exercises does, and grouping by that name made every test the
/// sibling of the function it tests. A demonstration target has to sit where the
/// probe actually looks.
///
/// Fixed and verified upstream. This is a reduction of the shape, kept here so the
/// probe can be pointed at a case whose answer is already known.
interface IVoicescapeRegistry {
    function resolvePage(string calldata username)
        external
        view
        returns (address owner, uint256 a, uint256 b, uint256 c, uint256 d);
}

contract VoicescapeReference {
    IVoicescapeRegistry public registry;

    error InvalidSeller();

    event PurchaseCompleted(
        address buyer,
        address seller,
        string listingRef,
        uint256 amount,
        uint256 fee
    );

    /// Resolves the recipient from the registry. The caller names a page, not an
    /// address, and cannot choose where the money lands.
    function tipPage(string calldata username) external payable {
        (address pageOwner, , , , ) = registry.resolvePage(username);
        payable(pageOwner).transfer(msg.value);
    }

    /// Takes the seller from the caller. Whatever address arrives here is paid, and
    /// the listing reference is only emitted.
    function buyListing(address seller, string calldata listingRef) external payable {
        if (seller == address(0)) revert InvalidSeller();
        payable(seller).transfer(msg.value);
        emit PurchaseCompleted(msg.sender, seller, listingRef, msg.value, 0);
    }
}
