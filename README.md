<!-- hawkridge-apps: built site, deployed by scripts/deploy-pages.mjs -->
# Hawkridge apps

24 small, free browser tools for 3D printing and electronics projects, by Hawkridge.

- **Quote vs Actual** — Price a 3D print job from your slicer figures, lock the quote, then record what the job really cost and see the difference.
- **BoardBox** — A two-part case for a Raspberry Pi or Arduino board, with standoffs on the real hole pattern and openings for the ports, taken from the manufacturer drawings.
- **PanelPlan** — Lay out switches, pots, encoders, jacks, fuse holders, USB-C and small displays on a front panel, with cutout sizes taken from the manufacturer datasheets.
- **FitGauge** — Print a peg and a plate of labelled holes to find the clearance your printer needs for parts that fit together, and keep that value in your browser.
- **InsertBoss** — Hole size, depth and wall for heat-set inserts, taken from the insert makers' own datasheets, with a boss to merge into your design and a test coupon.
- **KnobFit** — Knobs for potentiometer and encoder shafts, with bore sizes from the makers' datasheets, and clamp knobs that hold an M4 to M8 nut or bolt head.
- **BearingSeat** — Pocket rings, flanged housings and bolt-down blocks for ball bearings and linear bushings, with the pocket and shoulder sized from the bearing makers' catalogues.
- **RailClip** — DIN rail mounts for Raspberry Pi, Pico and Arduino boards: standoffs on the board makers' hole patterns, a fixed hook and a flexing latch that clip onto a TS35 rail.
- **MotionCalc** — Steps per mm and Klipper rotation_distance for belt and lead screw axes, extruder calibration, timing belt length and centre distance, and the top speed a flow limit allows.
- **TolSheet** — Tolerance stack-up for a closing gap, worst case and statistical, and ISO fits for a hole and a shaft, with a print view.
- **NameRun** — Name tags and keychains from a typed name: raised or inlaid letters on a bar or a base that follows the name, with a ring.
- **DrawerGrid** — Plan a drawer in Gridfinity units, place bins on the grid, and download the baseplate pieces and bins it needs.
- **TagSlot** — Click-in labels for Gridfinity bins, one at a time, from a list, or for every labelled bin of a DrawerGrid layout.
- **LithoRun** — A photo becomes a lithophane, a flat or curved panel that shows the picture with a light behind it.
- **PaintSlot** — Paint colour regions on an STL or 3MF and download a multi-colour 3MF with each colour on its filament slot.
- **PinTally** — Plan the wiring of an ESP32, ESP32-S3, Raspberry Pi Pico or Arduino Nano build before you solder.
- **CutterRun** — Cookie cutters, stamps, cutter and stamp pairs and stencil sheets from text, a shape, an SVG or a traced picture.
- **ListPlate** — The pictures and words for a model’s listing, made from your own STL or 3MF in the browser.
- **ToothRun** — Spur and helical gears, a rack and pinion, and roller-chain sprockets, cut the way a hob cuts them.
- **NozzleTally** — Print hours, the service schedule and a log of prints, services and calibrations for each of your printers.
- **LoopFlag** — Printed cable tags from a list: a clip that snaps onto the cable, or a tag held by a cable tie.
- **BomBench** — The parts list for a build with what it costs: bought parts in whole packs, printed parts per copy.
- **AmpTally** — How long a build runs on its battery, or whether its power supply is big enough.
- **KerfCrate** — Laser-cut boxes with finger joints that fit, because your kerf and the play you want are in the drawing.

Open them at **https://toolknox.github.io/hawkridge-apps/**

Everything runs in your browser. No account, no tracking, nothing is uploaded.

BoardBox, FitGauge, InsertBoss, KnobFit, BearingSeat, RailClip, MotionCalc, TagSlot, NozzleTally, LoopFlag, BomBench and AmpTally are free with every feature on and nothing to unlock.
Quote vs Actual, PanelPlan, TolSheet, NameRun, DrawerGrid, LithoRun, PaintSlot, PinTally, CutterRun, ListPlate, ToothRun and KerfCrate are free too, and also show Pro extras, which are not on sale yet.

This repository holds only the built website that GitHub Pages serves.

## Third-party code

BoardBox, PanelPlan, FitGauge, InsertBoss, KnobFit, BearingSeat, RailClip, NameRun, DrawerGrid, TagSlot, LithoRun, CutterRun, ToothRun and LoopFlag use [manifold-3d](https://github.com/elalish/manifold) 4.0.0
(`apps/boardbox/manifold.*`, `apps/panelplan/manifold.*`, `apps/fitgauge/manifold.*`, `apps/insertboss/manifold.*`, `apps/knobfit/manifold.*`, `apps/bearingseat/manifold.*`, `apps/railclip/manifold.*`, `apps/namerun/manifold.*`, `apps/drawergrid/manifold.*`, `apps/tagslot/manifold.*`, `apps/lithorun/manifold.*`, `apps/cutterrun/manifold.*`, `apps/toothrun/manifold.*`, `apps/loopflag/manifold.*`, unmodified), copyright the Manifold
authors, under the Apache License 2.0. Its licence text follows.

<details><summary>Apache License 2.0 (manifold-3d)</summary>

```text
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```

</details>

## Label standard

TagSlot's click-in labels follow the published dimensions of [Cullenect Labels V2](https://github.com/CullenJWebb/Cullenect-Labels)
by Cullen J Webb (MIT licence). TagSlot uses no code and no file of that project: the labels
are built from its published figures.

## Typefaces

NameRun ships four typefaces, unmodified, under the
[SIL Open Font License 1.1](https://openfontlicense.org): Open Sans Bold, Quicksand Bold, Merriweather Bold and Pacifico Regular
(`apps/namerun/OpenSans-Bold.ttf`, `apps/namerun/Quicksand-Bold.ttf`, `apps/namerun/Merriweather-Bold.ttf`, `apps/namerun/Pacifico-Regular.ttf`). Each licence text, with its copyright
notice, is served next to its font (`apps/namerun/OFL-OpenSans.txt`, `apps/namerun/OFL-Quicksand.txt`, `apps/namerun/OFL-Merriweather.txt`, `apps/namerun/OFL-Pacifico.txt`).

- Open Sans Bold: Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans)
- Quicksand Bold: Copyright 2011 The Quicksand Project Authors (https://github.com/andrew-paglinawan/QuicksandFamily), with Reserved Font Name “Quicksand”.
- Merriweather Bold: Copyright 2016 The Merriweather Project Authors (https://github.com/EbenSorkin/Merriweather), with Reserved Font Name "Merriweather".
- Pacifico Regular: Copyright 2018 The Pacifico Project Authors (https://github.com/googlefonts/Pacifico)

TagSlot ships four typefaces, unmodified, under the
[SIL Open Font License 1.1](https://openfontlicense.org): Open Sans Bold, Quicksand Bold, Merriweather Bold and Pacifico Regular
(`apps/tagslot/OpenSans-Bold.ttf`, `apps/tagslot/Quicksand-Bold.ttf`, `apps/tagslot/Merriweather-Bold.ttf`, `apps/tagslot/Pacifico-Regular.ttf`). Each licence text, with its copyright
notice, is served next to its font (`apps/tagslot/OFL-OpenSans.txt`, `apps/tagslot/OFL-Quicksand.txt`, `apps/tagslot/OFL-Merriweather.txt`, `apps/tagslot/OFL-Pacifico.txt`).

- Open Sans Bold: Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans)
- Quicksand Bold: Copyright 2011 The Quicksand Project Authors (https://github.com/andrew-paglinawan/QuicksandFamily), with Reserved Font Name “Quicksand”.
- Merriweather Bold: Copyright 2016 The Merriweather Project Authors (https://github.com/EbenSorkin/Merriweather), with Reserved Font Name "Merriweather".
- Pacifico Regular: Copyright 2018 The Pacifico Project Authors (https://github.com/googlefonts/Pacifico)

LithoRun ships one typeface, unmodified, under the
[SIL Open Font License 1.1](https://openfontlicense.org): Open Sans Bold
(`apps/lithorun/OpenSans-Bold.ttf`). Each licence text, with its copyright
notice, is served next to its font (`apps/lithorun/OFL-OpenSans.txt`).

- Open Sans Bold: Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans)

CutterRun ships four typefaces, unmodified, under the
[SIL Open Font License 1.1](https://openfontlicense.org): Open Sans Bold, Quicksand Bold, Merriweather Bold and Pacifico Regular
(`apps/cutterrun/OpenSans-Bold.ttf`, `apps/cutterrun/Quicksand-Bold.ttf`, `apps/cutterrun/Merriweather-Bold.ttf`, `apps/cutterrun/Pacifico-Regular.ttf`). Each licence text, with its copyright
notice, is served next to its font (`apps/cutterrun/OFL-OpenSans.txt`, `apps/cutterrun/OFL-Quicksand.txt`, `apps/cutterrun/OFL-Merriweather.txt`, `apps/cutterrun/OFL-Pacifico.txt`).

- Open Sans Bold: Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans)
- Quicksand Bold: Copyright 2011 The Quicksand Project Authors (https://github.com/andrew-paglinawan/QuicksandFamily), with Reserved Font Name “Quicksand”.
- Merriweather Bold: Copyright 2016 The Merriweather Project Authors (https://github.com/EbenSorkin/Merriweather), with Reserved Font Name "Merriweather".
- Pacifico Regular: Copyright 2018 The Pacifico Project Authors (https://github.com/googlefonts/Pacifico)

LoopFlag ships four typefaces, unmodified, under the
[SIL Open Font License 1.1](https://openfontlicense.org): Open Sans Bold, Quicksand Bold, Merriweather Bold and Pacifico Regular
(`apps/loopflag/OpenSans-Bold.ttf`, `apps/loopflag/Quicksand-Bold.ttf`, `apps/loopflag/Merriweather-Bold.ttf`, `apps/loopflag/Pacifico-Regular.ttf`). Each licence text, with its copyright
notice, is served next to its font (`apps/loopflag/OFL-OpenSans.txt`, `apps/loopflag/OFL-Quicksand.txt`, `apps/loopflag/OFL-Merriweather.txt`, `apps/loopflag/OFL-Pacifico.txt`).

- Open Sans Bold: Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans)
- Quicksand Bold: Copyright 2011 The Quicksand Project Authors (https://github.com/andrew-paglinawan/QuicksandFamily), with Reserved Font Name “Quicksand”.
- Merriweather Bold: Copyright 2016 The Merriweather Project Authors (https://github.com/EbenSorkin/Merriweather), with Reserved Font Name "Merriweather".
- Pacifico Regular: Copyright 2018 The Pacifico Project Authors (https://github.com/googlefonts/Pacifico)
