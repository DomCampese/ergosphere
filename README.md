# Ergosphere

A spinning black hole, ray traced live in your browser: https://domcampese.github.io/ergosphere/

Drag to orbit, pinch or scroll to zoom, feed it a star, collide two, or fall in. Or press **Play the film** for a three-minute guided tour with its own synthesised score.

- **Curved light.** Each pixel integrates a null geodesic through the Kerr metric in Kerr-Schild coordinates, using Hamilton's equations with analytic gradients and a midpoint integrator.
- **A camera that obeys relativity.** The view is built from an orthonormal frame carried by the observer, so aberration and Doppler shift come from the maths. The coordinates stay regular at the horizon, so you can cross it.
- **Volumetric disk.** Blackbody colour from Planck's law, gravitational and Doppler shift, and differential rotation at Kerr orbital speeds.
- **A shredded star.** Up to 50,000 particles follow massive-particle geodesics on the GPU through transform feedback. They are splatted into a density and velocity map that the ray tracer then samples. Self-gravity is ignored, and a simple drag term settles the gas.
- **Two black holes.** A 36:29 pair spirals in on Peters' formula for energy lost to gravitational waves, merges, and rings down at the final hole's own frequency. Light bends around both at once by adding their Kerr-Schild fields, which is an approximation until they merge. The waves are drawn far stronger than life. The chirp plays at the true pitch for 65 Suns.
- **The ergosphere, drawn.** An optional mesh marks the surface inside which nothing can stay still.
- **Jets.** Brightness follows the square of the spin. Their shape is modelled, not simulated.
- **Telescope view.** The same scene, blurred and coloured like an Event Horizon Telescope image.
- **Stars as points.** Lensing changes their brightness and position, not their shape.
- **4K stills.** The camera button renders 24 samples per pixel and saves a PNG.
- **Bend light.** Fire a fan of photons past the hole and drag to aim. Paths are Kerr geodesics solved live, then seen through curved space again by the ray tracer.
- **A wormhole.** Fly through an Ellis wormhole into another galaxy's sky, with every ray traced through the throat (`wormhole.js`). Allowed on paper, never observed.
- **Post-processing.** HDR, temporal accumulation, bloom, ACES tone mapping and adaptive resolution.

Plain WebGL2 and JavaScript: no libraries, no build step. Open `index.html` to run it.

`shaders.js` holds the GPU code and `main.js` the engine.

## Photon Lab

Open **Photon Lab** for a separate Schwarzschild light-scattering experiment.
Tune the impact parameter, compare capture / knife-edge / escape presets, launch
an animated photon, download its trajectory, or share a reproducible experiment:
https://domcampese.github.io/ergosphere/#photon=5.205

The coordinate diagram integrates `u″ + u = 3u²` with RK4 from infinity,
where `u = 1/r`, `u(0) = 0`, and `u′(0) = 1/b`. The capture threshold is
`b = 3√3 M`; the photon sphere is at `r = 3 M`. This non-spinning experiment
is independent of the Kerr renderer. Animation speed is illustrative, and
reduced-motion users see the complete path immediately. The simulator pauses
while the modal is open. No new dependencies or build step.

Validation: `node --test tests/photon-physics.test.cjs`. Browser integration:
serve the repository on port 3000, then run `node tests/browser.cjs` with
Playwright available and Chromium at `/usr/bin/chromium`.
