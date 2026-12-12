# Auctioneer settings

**Outcome:** Active staff can view and save the auctioneer's business identity, contact details,
pickup instructions and time zone using the staff settings screen. Settings persist for this
installation and changes have attributable audit. Staff can select and change a default currency with two decimal places. Changing it clears the saved deposit amount and bid increment; a required-deposit default is also cleared so it can be configured again. New auctions capture the saved default currency; existing auctions retain their currency.

The demo Business tab is the reference for fields and layout. The text, contact and time-zone
slice is implemented in the working tree; logo upload is being clarified. Public display and
application of defaults to new auctions remain separate;
public bidder-site display and settlement configuration are separate capabilities. Use synthetic
data. Test through the authenticated staff HTTP interface and directly at the database RLS,
privilege and audit boundary as needed. Browser and deployed checks remain separate.

[Local verification](../../docs/evidence/auctioneer-settings/local-verification.md).
The connected staff application provides `/staff/auctions` and `/staff/settings` with a left-hand menu; the
default root is the separate sample-data prototype unless the live-root option is enabled.

## Bidder registration instructions (v1)

Active staff can save optional standard registration instructions on the Bidder Registrations tab
and retrieve or clear them later. The existing settings authorization and attributable audit apply.
Staff approval remains required; these instructions are stored for the future bidder registration
journey and are not displayed to bidders yet. The authenticated settings HTTP interface and its
existing database authorization and audit boundary are the testing seams. Displaying instructions
is a separate follow-up blocked by the registration journey's design and implementation.

## Bidder website settings (v1)

Active staff can save website colors, announcement, default lot order, home page heading,
introduction and image with description, about and footer text, and help, policy and social links.
The home page image is stored in the settings database as a data URL, limited to 2 MiB of PNG,
JPEG or WebP data with an image description. The existing settings audit retains prior values,
including prior images. Values survive saving and reloading; malformed colors, links, sort orders
and image inputs are rejected. The existing authenticated settings HTTP and audit boundaries
cover this slice. Applying settings to the public website remains a separate follow-up. The owner
agreed to omit the preview's AI assistant settings under the current product scope.

## Auction defaults (v1)

Active staff can save optional defaults for buyer premium, auction terms, deposit requirement and
amount, bid increment, soft-close trigger window, extension duration and optional cap, and
collection location. The existing pickup instructions serve as the default collection instructions.
Amounts are entered in hundredths of the selected currency and durations in seconds. A soft-close duration is at least its
positive trigger window; an empty cap means unlimited. Changes are attributable in the existing
settings audit. These saved values do not yet populate auctions or lots or change existing rules.

Acceptance: settings survive a save and reload, invalid values are rejected without altering saved
settings, and the existing staff authorization and audit protections continue to apply. Exercise the
authenticated settings HTTP seam and the database privilege/audit boundary. Applying defaults to
new auctions and lots is a separate follow-up. Finance, email and logo settings remain separate.
