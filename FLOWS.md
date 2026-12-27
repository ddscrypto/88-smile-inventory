# Main flows

## Sign in
- Start: / · Steps: enter the PIN, tap a name · Expect: Dashboard with "Signed in as <name>"

## Check out a box
- Start: Scan · Steps: scan or type a lot number, "Check out 1 box" · Expect: "Checked out" and the number left from that lot

## Add boxes
- Start: Scan · Steps: scan a new box, choose quantity and location, "Add N to inventory" · Expect: "Added N boxes"

## Stock and reorder
- Start: Stock · Steps: tap a size; open Reorder · Expect: boxes for that size, target (admin edits); order list with "Copy order list"

## Physical count
- Start: Menu > Physical Count · Steps: Start a location, scan, Finish and review · Expect: missing / moved / added lists; only admin sees "Apply this count"

## Size check
- Start: Menu > Size Check (admin) · Expect: "Correct all N", or "All sizes match their barcodes"

## Surgical discard
- Start: a checked-out box · Steps: Surgical discard, confirm · Expect: status "Discarded", dashboard discard total goes up

## Permissions
- Staff: scan, add, check out/in, edit, count. No cost, delete, settings, targets, corrections or count approval (enforced by the server).
