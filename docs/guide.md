# How to use Texture Press

Each section explains one feature and has a short example to follow. The examples use the models in the app's **Samples** list, or two practice models from the [examples folder](../examples): [lizard.stl](../examples/lizard.stl) and [whale.stl](../examples/whale.stl).

- [The basics](#the-basics)
- [Choosing a pattern](#choosing-a-pattern)
- [Choosing where it goes](#choosing-where-it-goes)
- [Smooth areas in the same color](#smooth-areas-in-the-same-color)
- [Shaping the texture](#shaping-the-texture)
- [Your own text or image](#your-own-text-or-image)
- [Color](#color)
- [Size, turning and your printer bed](#size-turning-and-your-printer-bed)
- [Cutting a model into parts](#cutting-a-model-into-parts)
- [Making a flexi](#making-a-flexi)
- [Threads](#threads)
- [Checking and saving](#checking-and-saving)
- [Saving your project to change later](#saving-your-project-to-change-later)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [When something goes wrong](#when-something-goes-wrong)

## The basics

![A knob with a blue knurled side and red hexagons on top](guide/knob.jpg)

- **Open a model:** press **Open model**, or drop an STL, OBJ or 3MF file on the page. **Samples** has models to practice on.
- **Look around:** drag to turn, scroll to zoom, right-drag to slide. **Fit** brings the whole model back into view.
- **Compare:** hold **Hold for original** to see the model without texture.
- **Undo:** Ctrl+Z, or the arrows at the top right.

The colors you see (blue, red and so on) only show which texture is where. They are not printed unless you turn on [Color](#color).

### Example: a knob with a better grip

1. Choose **Knob** from Samples. It opens with two textures already on it.
2. Click the **Diamond knurl** tab at the top of the panel, then pick **Straight knurl** under Pattern. The side changes.
3. Drag **Depth** to about 1 mm.
4. Press **Save model** and open the file in your slicer.

## Choosing a pattern

![All the patterns](guide/patterns.jpg)

Click a pattern to use it. The names above the pictures (Grip, Geometric, Woven, Natural, Built, Decorative) narrow the list.

- **Shuffle** makes a new version of a natural pattern such as wood, bark, stone or crystals, so no two parts match. The version number lets you get the same one back later.
- **Add texture** puts a second pattern on the same model. Each has its own tab and settings. Where two meet, they blend together. Turn that off with **Blend into neighboring textures** under Fit and edges. A model can have up to 32 textures and colors.
- **My presets** keeps settings you like, in this browser.

## Choosing where it goes

| Tool | Use it for |
|---|---|
| **Faces** | Click a face to add the texture, and again to take it off. Best for parts from CAD. |
| **Split** | Smooth models, such as animals, where one click covers everything. It divides them into areas you can click one by one. |
| **Brush** | Painting the texture on by hand. Hold **Shift** to erase. |

**Where it goes**, in the panel, has shortcuts: Everything, Sides, Top, All but base and Clear. If a click picks too much or too little, change **Face picking angle** under Fit and edges.

### Example: texture only the body of an animal

![A whale split into colored areas](guide/split.jpg)

1. Open `whale.stl` and press **Clear**.
2. Press **Split** and click the whale. Each color is a separate area.
3. Slide **Parts** until the fins and tail have their own colors. Click any area to split it again.
4. Press **Done**, then click each area of the body to texture it.

The other ways to split: **By direction** separates top, sides and front, **With a line** cuts where you drag, and **Join** puts areas back together.

### Example: paint scales along its back

![A whale with scales brushed along its back](guide/brush.jpg)

1. Press **Clear**, pick **Scales** and press **Brush**.
2. Set the brush size with the slider, or with the **[** and **]** keys.
3. Drag along the back. Drag beside the whale to turn it.

## Smooth areas in the same color

**Smooth**, next to **Add** at the top, leaves part of a texture flat but keeps its color. You don't need a second tab with the same color, and it uses no extra filament.

- With **Faces**, click an area to make it smooth. Click it again to bring the texture back.
- With **Brush**, paint the parts that should be smooth. To bring the texture back, choose **Add** and paint over them.

The area takes the texture's main color, even if its low parts have their own color. **Clear** also removes the smooth areas of that texture.

### Example: a textured box with a smooth lid

1. Choose **Box** from Samples, pick **Hex tiles** and press **Everything**.
2. Tick **Color this model**.
3. Press **Smooth** and click the top of the box.

## Shaping the texture

- **Raise** adds material, **Cut in** removes it, and **Both** does half of each. Use Cut in when the part has to fit something, because the outside keeps its size.
- **Size** is how large the pattern is, and **Depth** how far it stands out. Most textures need at least 0.3 mm of depth to show.
- **Angle**, **Flip 180°** and the **Turn** buttons point the pattern the right way.
- **Softness** rounds it off. **Swap high and low** turns it inside out.
- **Fit and edges** can slide the pattern, leave a smooth border, keep sharp corners clean, and leave steep undersides smooth so they print better.

## Your own text or image

![A box with SPARE SCREWS raised on the lid](guide/text.jpg)

### Example: label a box

1. Choose **Box** from Samples and press **Clear**.
2. Pick **Your text** and type your label. Press Enter for a new line.
3. Press **Place it on the model** and click the lid.
4. Set **Width** and **Depth**.

**Your image** works the same way. A simple picture with strong contrast works best. **Once** places it one time, **Repeat** tiles it, and **Mirror repeat** flips every other one so the edges meet.

## Color

![A vase with red bricks and pale mortar](guide/color.jpg)

### Example: bricks with pale mortar

1. Choose **Vase** from Samples, pick **Brick** and press **Sides**.
2. Tick **Color this model**.
3. Tick **Give the low parts their own color**, then choose colors for the bricks and the mortar. **Low up to** sets how much counts as mortar.
4. Save as **3MF**. STL files cannot hold color.

Set up your filaments in the slicer before you open the file, in the order the panel lists. Two textures with the same color share one filament. OrcaSlicer reads up to 32 filaments from a file, and PrusaSlicer up to 15. To color an area without any texture, use the **Color only** pattern.

### Preview a filament

![A vase in two-color silk](guide/filament.jpg)

**Filament look** shows roughly how a special filament could look on your model.

1. Tick **Color this model**, then choose what to change: **Model**, **This texture** or **Low parts**.
2. Pick one from **Ready-made**, or set it up yourself:
   - **Standard**, **Matte** or **Silk** sets how shiny it is.
   - **Two** or **Three** colors is for spools with the colors side by side. Turn the model to see them shift.
   - **Rainbow** changes color with height. **Repeats every** sets how tall one full set of colors is.

This is only an example. The saved file holds the first color, and the real print depends on the spool, the slicer settings and the size of the print. A two-color, three-color or rainbow spool counts as one filament.

## Size, turning and your printer bed

![A lizard at 150% on a 220 mm bed](guide/bed.jpg)

Open **Model size and turn**.

- Type a new width, depth, height or scale. All sides change together.
- Choose your **Printer bed**, or type its size. The bed is drawn at its real size, with a strong line every 50 mm, and you get a warning if the model doesn't fit.
- **Turn on X, Y or Z** turns the model a quarter turn.
- If a model opens far too small, it was probably drawn in inches or metres. Change **File units**.

## Cutting a model into parts

Press **Cut**. A plain drag only turns the model. To cut, hold **Shift** and drag a line across it, or press **Draw a cut** first. Hold **Ctrl** while drawing for a perfectly level or upright line.

| Kind | What you get |
|---|---|
| **Hinge** | Bends side to side. Prints in one piece. |
| **Rings** | Moves in every direction, like a chain. Prints in one piece and fits smaller models. |
| **Pins** | Two parts with matching holes, and loose pins to glue in. |
| **Screw** | Two parts that screw together. |
| **Plain** | Two parts with flat faces to glue. |

Choose **Painted line** to draw the seam freehand, for example along the edge of a mouth. Screw cuts are always flat.

Each cut has a number. Click it to change or delete just that one. **Try it** shows the parts moving, and the notes below it warn about anything that may not print or hold.

### Example: a whale that unscrews

![A whale in two halves joined by a screw](guide/screw.jpg)

1. Open `whale.stl`, press **Cut** and choose **Screw**.
2. Hold **Shift** and drag across the body, just ahead of the fins.
3. Slide **Try it** to see the screw.
4. Save. An STL with separate parts is saved as a zip, with one file for each part.

## Making a flexi

![A lizard bending at four hinges](guide/flexi.jpg)

### Before you start: test your printer

Every printer needs a slightly different gap. Choose **Joint gap test** from Samples and print it flat. It has four joints, each looser than the last, numbered by the notches to their right. Find the tightest one that moves freely, then click its number in the app to read its **Gap**.

### Example: a flexi lizard

1. Open `lizard.stl`, pick **Scales** and press **Everything**.
2. Press **Cut** and choose **Hinge**.
3. Hold **Shift** and drag across the tail. Repeat for each joint, leaving some space between them.
4. Set **Gap** to the one from your test.
5. Slide **Try it** to watch it bend, and read the notes.
6. Save, and print it flat on the bed without supports.

If a joint is too thin, make the model bigger or use Rings.

### Example: hidden rings with a curved seam

![A whale with two rounded, curved joints](guide/painted.jpg)

1. Open `whale.stl`, press **Cut**, then choose **Rings**, **Painted line** and **Rounded**.
2. Hold **Shift** and paint a curve across the body.
3. Press **Turn around** if the rounded side should be on the other part. A smaller **Bend** gives a narrower seam.

This whale is only 6 cm long and its body is off the bed, so the notes say to use supports and that the thinner rings may snap. Scale it up for a real print.

## Threads

![A box with a threaded hole and a matching bolt](guide/thread.jpg)

### Before you start: test your printer

Choose **Thread fit test** from Samples and print the strip and its bolt. Find the tightest hole the bolt turns in freely, then click its number in the app to read its **Gap**.

### Example: a threaded hole with its own bolt

1. Choose **Box** from Samples and press **Thread**.
2. Choose **Hole** and size **M10**. A ring shows the size under the pointer.
3. Click the top of the box.
4. Tick **Add a bolt that fits**, then save.

- **Post** makes a threaded post, and can add a nut.
- **Existing** threads a round hole or peg the model already has. Click inside the hole, or on the side of the peg. The size is matched for you.
- **Straight** points the thread exactly up, down or sideways, instead of square to a sloping surface.

With a 0.4 mm nozzle, use M6 or larger. Threads print best standing upright.

## Checking and saving

**Print check**, at the bottom of the panel, warns about problems before you print. Set your **Nozzle** there first, because the warnings and the joint gaps depend on it.

Then choose how fine the result should be:

- **Draft** and **Standard** suit most prints.
- **Fine** and **Ultra** are for small, detailed textures. The files are larger and take longer to make.

| Format | Use it for |
|---|---|
| **STL** | Any slicer. One color. |
| **3MF** | Color, or several parts in one file. |
| **OBJ** | Other 3D programs. |

The saved file keeps the model's original position, so it still lines up in CAD unless you turned or scaled it.

## Saving your project to change later

**Save model** makes the file you print. **Save project**, at the top right, keeps your work so you can change it later: the model, textures, colors, smooth areas, cuts, threads, images and text are all in one file ending in `-project.json`.

To carry on, press **Open model** and choose that file, or drop it on the page. It also opens on another computer. Undo starts fresh when you open a project.

The app also remembers the last model you worked on in the same browser, but only that one.

## Keyboard shortcuts

| Key | Action |
|---|---|
| F, S, C, H, B | Faces, Split, Cut, Thread, Brush |
| M | Smooth |
| D | Draw a cut (in Cut) |
| Delete | Delete the chosen cut or thread |
| [ and ] | Smaller or larger brush |
| R | Shuffle the pattern |
| T | Flip the pattern 180° |
| 0, 7, 1 | Fit, Top, Front |
| O (hold) | Show the original |
| W | Show the triangles |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+S | Save project |
| Esc | Back to Faces |

## When something goes wrong

- **One click covers the whole model.** Use Split.
- **The texture barely shows.** Raise Depth to 0.3 mm or more, or make Size larger.
- **"The two sides are still connected."** Draw the line right across the model, past both edges.
- **A joint is too small.** Make the model bigger, or use Rings instead of a hinge.
- **Colors are missing in the slicer.** Save as 3MF, and set up the filaments before opening it.
- **Cutting won't start.** Use the downloaded `Texture-Press.html` in your browser.
- **It is slow.** Very detailed models take longer. Work in Draft, then switch to a finer setting before saving.
