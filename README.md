# SwitchForge

SwitchForge makes 3D-printable light switch locks and labels. Pick the switch (toggle or Decora rocker), type a label
with text, your phone's emoji or a built-in icon, and save a two-color 3MF for your slicer. It's meant for switches
that should stay put, like the one that powers a doorbell camera or smart bulbs, and the label says why.
It runs entirely in your browser: nothing is uploaded.

## What it makes

- **Toggle lock cover:** goes over the wall plate you have and is held by the plate's own two screws (a little longer
  ones). A raised frame stands around the toggle, and an arm on a hinge flips over it. The arm crosses in front of the
  lever's pivot, so the lever stays up or down, whichever way it was set. The arm swings aside to free it. Or choose a
  lid that covers the whole toggle.
- **Decora lock cover:** the same idea for rocker switches. By default the lid covers only the half of the rocker that
  sticks out when the switch is set the way you want to keep it (top or bottom, 25 to 60% of the rocker), so the switch
  still shows. A lid over the whole rocker is a choice too. The hinge goes on the left or the right.
- **Latch, per switch:** a snap hook (a springy finger under the tab hooks under a nub at the foot of the frame's ramp,
  hanging into a pocket in the strap), or a slim snap (small pegs on both sides of the tab snap into dips in two springy
  posts on the frame). The raised frame ramps up from the strap at 45 degrees, and the strap is as wide on each side of
  the switch.
- **Hinge:** printed pins on the arm that snap down slots into the frame's knuckles once and then turn (the default),
  or a piece of 1.75 mm filament as the pin.
- **Up to 12 gangs:** locks and tags for the plates you have go up to 12 gangs, shown as faceplates of up to 4: the
  first on top, the next under it, and a third under that, all on one center line. Locks are only checked against
  their neighbors on the same plate. A printed plate goes up to 4 gangs. With
  more than one gang, the ☰ menu (and the ‹ › buttons) shows one gang's card at a time and centers the preview on it,
  or All gangs shows every card. When the parts don't fit one bed, Save 3MF saves a file for each bed, with each
  gang's pieces kept together.
- **Label styles:** inlaid in a second color (flush), cut in (one color), or raised for a one-color printer: the text
  stands on the face, the part prints with that face up, and the Result list gives the height to add a pause and
  swap filament. Save 3MF saves one file for each pause height (and one for parts with no raised text), so each print
  needs only one pause.
- **Print only view:** the Print only button hides the wall, the plate you have and the switches, so the preview shows
  just the parts you print, where they go.
- **Finger tab:** a toggle lock's sticks out past the latch. A Decora lid's points up from a top-half lid and down
  from a bottom-half lid by default (out past the latch on a full lid), which keeps it narrow beside its neighbor and
  still gives you something to grab; you can set it to any of those.
- **Neighbor checks:** on one faceplate, locks that run into each other closed, or a lid that hits its neighbor
  before it opens to 90 degrees, get a red note; two that can each open but not both at once get a yellow one. Each
  comes with fix buttons (move a hinge, turn a Decora finger tab up or down, shorten it) and a "they go on different faceplates" button that
  turns the check off for that pair.
- **Settings for each gang:** each gang's card (Gang 1, Gang 2 and so on) holds everything that can differ between
  gangs: what's in it (toggle, Decora, outlet, keystone or blank), its labels and their style (font, letter height, alignment,
  depth), and, folded away, its lock sizes, latch, hinge and strap.
- **Shared settings:** with more than one gang, this folded section changes a setting on every gang at once. A gang
  with Same on all unticked for that setting keeps its own; tick it again and it takes the shared value back. Lock
  sizes are shared among gangs of the same kind (toggle with toggle, Decora with Decora).
- **Back to the default, undo and redo:** every setting but the label wording has a ↺ button that puts it back to its
  default, and Undo and Redo (or Ctrl+Z and Ctrl+Y) step through your changes.
- **On a printed plate:** when you print the wall plate too, the lock drops its strap. By default its frame prints
  on its own and its foot drops into a shallow pocket in the plate's face, which lines it up for gluing, so the plate
  can still print face down. Or pick one piece: the frames are built onto the plate, which then prints face up and
  needs supports under its face.
- **Turn locks:** a flat lock held by one of the plate's screws, that swivels on it. Turned in, its block stands in
  the toggle's path and keeps it on (bottom screw) or off (top screw); turned aside, the switch is free. Tighten the
  screw until it turns stiffly. A duplex-style switch and outlet combo gets one on its middle screw.
- **Top or bottom hinge:** a full lid on a toggle or Decora can hinge at the top and flip up (or at the bottom and
  flip down), with the latch at the other end.
- **Decora switch and outlet combo:** a Decora-size device with a small rocker on top and an outlet under it; its lid
  covers the rocker and leaves the outlet open.
- **Ramped frame:** the raised frame slopes down to the strap on all four sides, and the hinge's knuckles slope into
  that ramp. Each arm or lid opens until it meets the ramp on the hinge side (about 170 to 180 degrees).
- **Joined lock bases:** on the plate you have, the lock bases on each faceplate can be one piece, one strap on the
  plate's screws covering 2, 3 or 4 switches, with each arm or lid still its own print.
- **Labels on the lock:** on the arm or lid, and on a toggle lock, optional label panels on the strap above or below.
- **Printed wall plate (optional):** 1 to 4 gangs, each one toggle, Decora, outlet, combo, keystone or blank, in standard, midway or
  jumbo size, with a label for each gang. It prints face down, so the labels are the first layers on the bed.
- **Keystone gangs:** 1, 2 or 3 ports in a column, or 4 or 6 in two columns, for network, coax, HDMI or any other
  keystone jack, with a label beside each port (like IN and OUT) and one for the whole gang, or one label above the
  ports and one below (like In: Router and Out: Office). The openings are the
  standard 14.9 × 19.2 mm keystone cutout, and the plate is thinned to 1.8 mm around each one so the jack's clips reach
  over it (both are sliders). Keystone and blank gangs use box-mount screws, 3-9/32 in (83.3 mm) apart.
- **Outlet gangs:** a duplex outlet, a single outlet (one round receptacle, 1.406 in) or a switch and outlet combo
  (a duplex-style device like Leviton 5225, which fits a duplex plate). Outlets get no lock cover. On a printed plate
  each gets one label, above or below, or a label above and one below (like Lamp and Always on). Duplex and combo
  plates use the one middle screw; a single outlet's screws are 2-3/8 in apart, like a toggle's.
- **Keystone tags for the plate you have:** without printing a plate, a keystone gang can get a tag above the ports
  and a tag below them, as one piece joined by bars that run beside the ports (that keeps both centered) or as two
  separate tags. Each tag reaches out to the plate's screw and either rings the screw head (stick it on with tape or
  glue) or has a hole the screw goes through.

Lock covers use the wall plate's two standard screw holes (2-3/8 in apart for toggle, 3-13/16 in for Decora), so they
line up with every switch box.

## Labels

- **Text** in one of four bundled fonts: Atkinson Hyperlegible Bold, Roboto Condensed Bold (narrow), Allerta Stencil
  and Black Ops One. Two or three lines are fine.
- **Emoji** from any keyboard. They're drawn with Noto Emoji, a one-color outline emoji font, so a color emoji like 📹
  becomes clean line art that prints, the same on every computer and phone.
- **Icons:** about 100 picked for switches and ports (cameras, a doorbell camera, bulbs and a smart bulb, lamps, hubs,
  ethernet, HDMI, coax, power, locks, warnings, rooms), and a search through the full Lucide set of about 2,500. In the text an icon shows as
  `{webcam}`.
- **Size and place:** the letter height slider, or **Max**, which keeps every label as tall as its space allows and
  follows along as you change the arm, lid or plate sizes. A label never goes past its space; it stays 1/4 mm in from
  each edge. A 3 by 3 alignment grid, like a spreadsheet's, puts labels left, center or right and top, middle or bottom
  in their space, and lines up the lines of a two-line label the same way.
- **Two colors:** each label is its own part, named Label, set to filament 2 in the 3MF, inlaid flush with the face.
  The arm, lid and printed plate print face down, so their labels are on the bed. Or choose **Cut in** for one color.

## The hinge

The hinge sits in over the frame's wall on its side, just clear of the switch opening, and the frame's wall there
stays low under the arm's knuckle. That keeps each lock narrow, so two Decora lids side by side fit whichever way they
hinge.

By default the arm has short printed pins at both ends of its knuckle. They snap down slots in the frame's knuckles
once, and then the arm turns. Or pick a piece of 1.75 mm filament as the pin, cut to the length the page shows (22 mm
for a toggle lock, 50 mm for a Decora lid): the frame's knuckles hold the pin (1.95 mm hole) and the arm turns on it
(2.05 mm), both teardrop shaped so they print without supports. Every size is a slider, and the latch's grip is one
too (0 turns it off). The latch starts as the slim snap; the snap hook is the other choice.

## Printing

- The lock base prints strap side down (the frame on its own on a printed plate); the arm or lid prints face down; the plate prints face down. No supports.
- The 3MF is laid out for a 270 mm bed (Snapmaker U1). Snapmaker Orca, OrcaSlicer and Bambu Studio read the label's
  filament from the file; if a slicer doesn't, set the Label part's filament by hand.
- Screws: on the plate you have, its #6-32 screws go through the lock's strap as well, so use screws about 1/8 in (3 mm) longer than
  the plate's own. 1/2 in usually works.

## Version

The foot of the page shows the version and when it was last updated, and says whether a newer one is out (it reads
`version.json` fresh each time). Each release bumps `data-version` and `data-updated` in `index.html` and `version.json`
together; a test checks that they match.

## How it's built

Static files, no build step, no install. It loads [mesh-kit](https://github.com/Drgn-Lrd/mesh-kit) v0.7.1 (Manifold,
three.js, 3MF zip) from the shared site at `../mesh-kit/`, along with the Drgn_Lrd tools menu and colors.

To work on it locally, clone mesh-kit beside it and serve the folder that holds both:

```
some-folder/
  mesh-kit/
  SwitchForge/
```

Tests run in Node: `node tests/run.mjs`. Label tests need `@napi-rs/canvas` (install it in this folder, or point
`SWITCHFORGE_CANVAS` at a folder whose `node_modules` has it); without it they're skipped.

## Plan

1. Toggle and Decora lock covers, labels with text, emoji and icons, printed plates, two-color 3MF (done)
2. Keystone gangs with a label for each port, and outlet gangs (done)
3. A hinge and snap fit test print, and printed fits tuned from it
4. More switch styles (paddle and smart-switch remotes), and share links for a setup

## Credits and licenses

SwitchForge is GPL-3.0 (see LICENSE). Bundled fonts are under the SIL Open Font License (Atkinson Hyperlegible,
Allerta Stencil, Black Ops One, Noto Emoji) and the Apache License 2.0 (Roboto Condensed); see `fonts/LICENSES.md`.
Icons are from [Lucide](https://lucide.dev) (ISC, see `icons/LICENSE`); `doorbell-camera` and `smart-bulb` were drawn
for SwitchForge.
