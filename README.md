# Texture Press

A tool for adding textures and color to 3D models. Open an STL, OBJ or 3MF file, choose where the texture goes, and save a new file ready for your slicer.

![Texture Press with a creature head: orange skin, green scales and yellow eyes](docs/screenshot.png)

## Download

**[Get Texture-Press.html](https://github.com/Bloorfer/texture-press/blob/main/Texture-Press.html)** (about 2 MB), then click the **Download raw file** button (a down arrow) at the top right of the file. This page always has the newest version.

Double-click the file to open it in your browser. There is nothing to install, it works without internet, and your models never leave your computer. It has been tested in Chrome's engine; other browsers may work too.

To update, download it again and replace the old file. The version number is at the bottom of the panel on the right.

## What it does

- **Patterns:** knurls, hex, leather, wood, bark, scales, brick, carbon fiber, crystals and more. Natural ones can be shuffled so no two parts match.
- **Your own image or text**, on one line or several.
- **Choose where it goes:** click faces, paint with a brush, or split a smooth model into parts.
- **Cut and joints:** cut a model into parts, or turn a solid model into a flexi with hinges or linked rings that print in one piece.
- **Color:** one color for the model and one for each texture, saved in 3MF files for multicolor printing.
- **Print check:** warns about detail too fine for your nozzle, thin walls and more.

## Tips

- Drag to turn the model and scroll to zoom. Press Ctrl+Z to undo.
- If a click selects nearly the whole model, use **Split** to divide it into parts.
- If the pattern points the wrong way, use **Flip 180°** under Shape.
- STL files cannot hold color. Save as 3MF, and set up your filaments in the slicer before opening the file.
- For Fusion 360 and other CAD programs, export an STL or 3MF first.

## Making a flexi

1. Press **Cut**, then hold **Shift** and drag a line across the model where it should bend. Or press **Draw a cut** first. A plain drag only turns the model. Choose **Painted line** to draw the seam freehand. Repeat for each joint.
2. Use **Try it** to see how it moves, and read the notes under it. Click a number to change just that joint.
3. Print it flat, without supports.

Hinges bend side to side; rings move in every direction and fit smaller models. Both print best with the model lying flat on the bed. The gap follows the **Nozzle** setting. Printers differ, so first print the **Joint gap test** from the Samples list: it has four joints, each with a wider gap, numbered by the notches to their right. Use the smallest gap that moves freely.

With **Rings**, choose **Rounded** faces to hide the rings: one side is domed and the other cups over it. **Turn around** swaps the sides, and a smaller **Bend** gives a narrower seam.

If the model is too small for a joint, make it bigger under **Model size and turn**. Choose your **Printer bed** there too, to see the model at its real size on it.

## Adding threads

1. Press **Thread**, pick **Hole** or **Post** and a size, then click the model where it should go. A drag only turns the model.
2. To thread a round hole or peg the model already has, choose **Existing** and click inside it. The size is matched for you.
3. Tick **Add a bolt that fits** (or a nut) to print the matching part too.

Print the **Thread fit test** from the Samples list first, and use the smallest gap that turns freely. Threads print best standing upright, at M6 or larger with a 0.4 mm nozzle. To make a model in two halves that screw together, use **Cut** and choose **Screw**.

## Something wrong?

[Open an issue](https://github.com/Bloorfer/texture-press/issues) and say what you did, what happened, and which browser and slicer you use.

## For developers

The source is in `src/`, as plain JavaScript. `npm install` and `npm run build` pack it into `Texture-Press.html`; `npm test` runs the checks (see `tests/run.sh` for what they need). `desktop/` holds an early Electron wrapper that is not released yet.

It includes work by others, listed in [THIRD-PARTY.md](THIRD-PARTY.md).
