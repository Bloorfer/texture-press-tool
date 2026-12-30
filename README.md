# Texture Press

**A free tool that adds textures, flexi joints, screw threads and color to STL, OBJ and 3MF files for 3D printing.**

It is one file that opens in your browser. No account, no sign-up, no install, no ads, and it works without internet. Your models never leave your computer.

![Texture Press with a creature head: orange skin, green scales and yellow eyes](docs/screenshot.png)

**[Try it now in your browser](https://bloorfer.github.io/texture-press-tool/)** · **[Download](#download)** · **[Guide with pictures](docs/guide.md)** · **[Practice models](examples)** · **[Report a problem](https://github.com/Bloorfer/texture-press-tool/issues)**

## What you can make

| Flexi animals | Parts that screw together |
|---|---|
| ![A flexi lizard with four hinges](docs/guide/flexi.jpg) | ![A whale in two halves joined by a screw](docs/guide/screw.jpg) |
| **Labels and logos** | **Multicolor textures** |
| ![A box with SPARE SCREWS raised on the lid](docs/guide/text.jpg) | ![A vase with red bricks and pale mortar](docs/guide/color.jpg) |

- Add a knurled grip to a knob or tool handle.
- Put wood grain, leather, scales, stone or carbon fiber on a plain model.
- Turn a solid STL into an articulated, print-in-place flexi.
- Cut a model that is too big for the printer into parts with pins or a screw.
- Add a threaded hole, bolt or nut to a model you downloaded.

## Use it online

**[Open Texture Press](https://bloorfer.github.io/texture-press-tool/)**. There is nothing to download or sign up for. Your models are not uploaded: all the work happens in your own browser.

## Download

Prefer to keep a copy, or work without internet?


**[Get Texture-Press.html](https://github.com/Bloorfer/texture-press-tool/blob/main/Texture-Press.html)** (about 2 MB), then click the **Download raw file** button (a down arrow) at the top right of the file. This page always has the newest version.

Double-click the file to open it in your browser. There is nothing to install, it works without internet, and your models never leave your computer. It has been tested in Chrome's engine; other browsers may work too.

To update, download it again and replace the old file. The version number is at the bottom of the panel on the right.

## Features

- **53 patterns:** knurling, hex, honeycomb, leather, wood grain, fur, feathers, dragon scales, brick, stone, carbon fiber, chainmail, cable knit, crystals, Celtic knots, damask and more, as real geometry your slicer can print. Put several on one model, and they blend where they meet. Natural ones can be shuffled so no two parts match.
- **Your own image or text**, raised or engraved.
- **Smooth areas:** keep parts of a texture flat in the same color, such as the edge around a grip.
- **Choose where it goes:** click faces, paint with a brush, or split a smooth model into parts.
- **Cut and joints:** hinges or linked rings that print in one piece, or separate parts with pins, a screw or flat faces. Draw the cut as a straight line, or paint it freehand.
- **Threads:** M4 to M30, common inch sizes and your own, as holes, posts, bolts and nuts. It can also thread a hole the model already has.
- **Size:** scale the model and see it at its real size on your printer's bed.
- **Color:** one color for the model and one for each texture, saved in 3MF files for multicolor printing.
- **Filament looks:** preview matte, silk, dual-color, tri-color and rainbow filaments on your model.
- **Projects:** save your work in one file and open it later to change something.
- **Print check:** warns about detail too fine for your nozzle, thin walls, joints that could slip apart and more.

## Questions

**Is it really free?** Yes. There is no paid version, no trial and nothing to sign up for.

**Do I need to know CAD or Blender?** No. You click the model, pick a pattern and save.

**Which slicers does it work with?** Any slicer that opens STL or 3MF files, such as OrcaSlicer, Bambu Studio, PrusaSlicer or Cura.

**Will the joints and threads work on my printer?** They pass checks on the computer, but they are new and few people have printed them. Print the **Joint gap test** or **Thread fit test** from the Samples list first, and please [say how it went](https://github.com/Bloorfer/texture-press-tool/issues).

**Can I use it for CNC?** It saves models, not toolpaths, so you would still need CAM software.

## Tips

- Drag to turn the model and scroll to zoom. Press Ctrl+Z to undo.
- If a click selects nearly the whole model, use **Split** to divide it into parts.
- If the pattern points the wrong way, use **Flip 180°** under Shape.
- STL files cannot hold color. Save as 3MF, and set up your filaments in the slicer before opening the file.
- For Fusion 360 and other CAD programs, export an STL or 3MF first.

## Something wrong?

[Open an issue](https://github.com/Bloorfer/texture-press-tool/issues) and say what you did, what happened, and which browser and slicer you use.

## About

I made this because I was tired of creating accounts just to use a tool. It was built with [Claude](https://claude.com/claude-code), which wrote the code.

## License

[MIT](LICENSE). You can use, change and share it freely. The libraries inside have their own licenses, listed in [THIRD-PARTY.md](THIRD-PARTY.md).

## For developers

The source is in `src/`, as plain JavaScript. `npm install` and `npm run build` pack it into `Texture-Press.html`; `npm test` runs the checks (see `tests/run.sh` for what they need). `node docs/pictures.cjs` lists the guide's pictures, and with a name takes that one again. `desktop/` holds an early Electron wrapper that is not released yet.

It includes work by others, listed in [THIRD-PARTY.md](THIRD-PARTY.md).
