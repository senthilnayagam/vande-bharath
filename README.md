# The Vande Bharath

An endless ride on India's Vande Bharat Express, in a browser tab, built in three.js on WebGPU. The
white-and-navy 8-car train runs out from Chennai towards Bengaluru and back, under a 25 kV overhead
line, through wheat fields, lakes, rivers, pine forest, tunnels, station towns and over a great stone
viaduct. It starts at golden hour and runs through sunset into the night, when the coaches light up.
The train, the land, the trees, the water, the sky, the sound and the interface are all made in code.
There are no image files, 3D models or audio recordings behind any of it.

[![The Vande Bharath: a minute of the ride, from golden hour to night](media/vande-bharath-reel.webp)](https://senthilnayagam.github.io/vande-bharath/)

*A second of each shot from the 60-second film (1080p, 24 fps, with sound). It is drawn frame by frame from the running build by `tools/render-video.mjs`
and cut together in DaVinci Resolve. Nothing in it is composited or retouched.*

<p align="center">
  <a href="https://senthilnayagam.github.io/vande-bharath/"><img src="https://img.shields.io/badge/ride_it-live-1d4fb8" alt="Ride it live"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-e9b96b" alt="MIT license"></a>
</p>

**Ride it: https://senthilnayagam.github.io/vande-bharath/**

For a hands-off ride, [`?director=1`](https://senthilnayagam.github.io/vande-bharath/?director=1)
cuts between the cameras by itself with no interface.

It needs WebGPU, so use a current Chrome or Edge with a desktop GPU (a recent Mac works). A loading
screen stays up while the world is laid and the shaders compile. Browsers hold sound until your first
click or key.

## The train

- **Vande Bharat Express (Train 18)** in the white and navy livery, with the royal blue stripe and
  "VANDE BHARAT EXPRESS" lettering. The **8-car set**: an aerodynamic driving car at each end and six
  chair cars between them. The two end cars are the same car turned round, because the unit runs
  either way: the leading one shows white headlamps, the trailing one red tail lamps.
- **Driver's cab** behind the raked wraparound windscreen, with the desk and its screens.
- **Chair car interior**: 15 rows of blue reclining seats, 2 + 3 across, facing the way the train
  runs; grey laminate walls, wide fixed windows with their blinds rolled up, luggage racks with
  reading lights, a curved white ceiling with two LED light lines, glass end doors under amber
  passenger displays. Distant windows on the other coaches are ray-traced into an imaginary one.
- **Electric**: raised single-arm pantographs on two of the cars press up against the contact wire
  of a 25 kV overhead line (masts with cantilevers every 48 m, catenary and droppers, hangers in the
  tunnels). No smoke.
- **The line**: the stations of the Chennai Central – KSR Bengaluru main line in route order:
  Perambur, Avadi, Tiruvallur, Arakkonam Jn., Sholinghur, Walajah Road Jn., Katpadi Jn., Gudiyattam,
  Ambur, Vaniyambadi, Jolarpettai Jn., Kuppam, Bangarapet Jn., Malur, Whitefield, Krishnarajapuram,
  Bengaluru Cantt. and KSR Bengaluru, then back down to MGR Chennai Central. The platform boards
  are Indian Railways yellow, with the state's script (Tamil, Telugu or Kannada) and Hindi above
  the English.
- **Sound**: traction-motor whine that climbs with the speed, the inverters' stepped "singing" as it
  pulls away, blowers, rail joints, and an air horn before tunnels, over the viaduct and on the
  approach to stations.

![Down the aisle of the chair car at golden hour](media/vb-chair-car-aisle.webp)

## Controls

| Key or action | What it does |
|---|---|
| **C** | Driver's cab. Press again to go back to the drone view |
| **D** | Director mode: cuts between the cameras every few seconds, with no interface |
| **1** to **5** | Drone chase, trackside, viaduct, inside a chair car, tunnel exit. Press again to recompose the shot |
| Drag, or click to capture the mouse | Look around (manual mode) |
| **W** / **S** | Faster / slower, from a standstill to 130 km/h. It cruises at 65 |
| **H** or the camera button | Photo mode, which hides the interface. Click, tap, H or Esc brings it back |
| **M** or the speaker button | Sound on and off |
| **?** | Show the keys again |

Manual mode shows the time and weather, the next station and its distance, and the speed.

| URL option | Effect |
|---|---|
| `director=1` | Starts in director mode |
| `hud=0` | No interface |
| `cam=hero` | Starts on a composed shot: `hero`, `drone`, `trackside`, `bridge`, `interior`, `tunnel`, `sunset`, `dusk`, `dusk-interior`, `cab` or `dusk-cab` |
| `time=0..1` | Time of day to start at: 0 is golden hour, 1 is blue hour (default 0.1) |
| `dayspeed=2` | Makes the day pass faster |

## The cameras

| Key | Camera | What it does |
|---|---|---|
| 1 | Drone chase | Drifts around the leading car's front quarter, and climbs until ground and trees no longer hide the train |
| 2 | Trackside | Sets up low beside the rails, widens as the train arrives and shakes as it passes |
| 3 | Viaduct | Scouts viewpoints across the valley for one that sees the span, with the train against sky and haze |
| 4 | Chair car | A window seat looking forward at the country going by, or standing at the end of the coach looking back down the aisle |
| 5 | Tunnel exit | Keyed to distance past the portal, so it holds at any speed. The exposure opens in the dark and closes in the sun |
| C | Driver's cab | The driver's seat behind the windscreen, swaying with the car and knocking at each rail joint |

Director mode works like a film editor. It picks the next shot early, streams in that stretch of
line if it is somewhere else, and cuts once it is ready.

![From the driver's seat](media/vb-drivers-cab.webp)

## Running it locally

Open `index.html` in Chrome or Edge. It is a single self-contained file that runs straight from
disk, with three.js bundled in.

To change it:

```
git clone https://github.com/senthilnayagam/vande-bharath.git
cd vande-bharath
git checkout vande-bharat
npm install
npm run dev        # live development server
npm run build      # rebuilds index.html
```

GitHub Pages serves the root `index.html` from the `vande-bharat` branch, so a change goes live
when the rebuilt file is pushed.

## The film

The 60-second film is ten 6-second takes, rendered frame by frame from the ride itself at
1920×1080 and 24 fps while the ride and its shaders advance exactly one frame at a time: the
golden-hour opening, the chair-car aisle, the viaduct with the horn, a trackside pass, the tunnel
exit, the driver's cab, a window seat at sunset, sunset in the fields, the chair car at night and the
night lights passing. The soundtrack is rendered offline from the same frames by the live sound
engine.

To record it again on your own machine (a Mac's GPU works; it needs ffmpeg):

```
sh tools/record-vande-bharat.sh
```

That writes `film/vande-bharat-60s.mp4`, each take to `film/segments/` and a still of each to
`film/stills/`, and then sets the film up for DaVinci Resolve: run **Workspace → Scripts → Utility →
Vande Bharat Express** in Resolve to build the project (1080p 24 fps, the takes in a bin, the
timeline with a named marker at each cut), or import `film/vande-bharat-60s.fcpxml` with
**File → Import → Timeline**. The shot list is `tools/film-vande-bharat.json`.

![Sunset in the fields](media/vb-sunset-in-the-fields.webp)

## How it works

### One line that keeps going

The world is a seeded sequence of set pieces. Web workers build the ground in 200 m chunks, which
stream in 2.5 km ahead of the train and 1.1 km behind it. A floating origin jumps forward in
1,024 m steps, and every world-space texture tile divides that distance, so nothing visibly moves
when it does.

### Grass and trees on the GPU

Each frame a compute pass walks three rings of about 90,000 world-fixed candidate cells, reads what
grows under each one and appends the survivors to indirect draw lists. Trees live in one storage
buffer and are culled the same way into detailed, merged and impostor levels, with separate caster
lists for each shadow cascade.

### The train in code

`src/train/vb.js` builds the driving car's nose as a superellipse section swept along its length,
with the livery lines as exact edges in the mesh, and the chair-car bodies with true window openings.
`src/train/chaircar.js` furnishes the camera coach. Sunlight through the windows is worked out per
pixel (does the ray to the sun leave through a window, past the seat backs?), and the light of the
LED lines and the windows is baked per vertex.

### Light, air and water

One sun drives four shadow cascades out to 650 m, with the long shadows of distant hills baked
beyond them. The sky, the haze, the environment light and the water's sky reflection all call the
same atmosphere functions, so far land fades into exactly the colour behind it. The frame gets ACES
tone mapping, bloom and 4x MSAA.

### Time of day

Golden hour, sunset, dusk and blue hour are one keyed track, so sun, sky, haze and lamps always
agree. After the night has held for a while, the clock rolls back to gold while the camera is inside
a tunnel, and the train comes out into a new evening.

![The chair car at night, under its LED lights](media/vb-night-chair-car.webp)

### Sound without samples

Every sample and echo is computed at load, in a worker, and played through Web Audio. The traction
motors and inverters are oscillators that follow the speed; a rail clack is scheduled as each axle
crosses a joint; around that are wind, rolling noise, birds that change with the hour and crickets
as the light goes.

## Layout

```
index.html      the built ride, one self-contained file
src/
  main.js       boot, frame loop, URL options
  world/        the endless line: layout, stations, terrain, track, towns, streaming workers
  render/       renderer and bloom, atmosphere, sun and shadows, time of day, floating origin
  train/        the Vande Bharat (vb.js), the chair car interior (chaircar.js), materials
  structures/   track, overhead line, viaduct, bridges, tunnels, station towns, lineside
  vegetation/   GPU grass and wheat, trees and impostors, reeds
  water/        lakes, rivers, the planar mirror
  effects/      birds, dust motes (the old steam plume is switched off)
  camera/       the cameras, the driver's cab and the director
  audio/        the synthesised soundtrack
  ui/           controls and HUD
  capture/      frame-by-frame film capture
tools/          film recording, DaVinci Resolve project, capture and test scripts
media/          the pictures on this page
```

## Zero assets

There is no `TextureLoader`, `GLTFLoader`, `RGBELoader`, `AudioLoader`, `fetch`, `XMLHttpRequest`,
`new Image` or `createImageBitmap` anywhere in `src/`. The pictures in `media/` are output
of the ride, not input to it.

## Credits

The Vande Bharath is a fork of **[The Golden Line](https://github.com/StarKnightt/golden-line)** by
[Prasenjit Nayak](https://prasen.dev) ([@prasenx](https://x.com/prasenx)), an endless steam train ride
built by Claude Sonnet Next from the brief in [PROMPT.md](PROMPT.md). The world, the rendering, the
cameras and the sound engine are his; this fork replaces the train with the Vande Bharat Express and
adds the overhead line, the chair car, the Chennai – Bengaluru stations and the film tooling.
If you enjoy it, you can support the original author:
[Buy him a coffee](https://buymeacoffee.com/prasenx) or [sponsor him on GitHub](https://github.com/sponsors/StarKnightt).

Built with [three.js](https://threejs.org) (MIT), Vite and Playwright. The reference photographs the
original was art-directed against are listed in
[its README](https://github.com/StarKnightt/golden-line#credits); none of them is part of the ride.

## Licence

MIT. See [LICENSE](LICENSE).
