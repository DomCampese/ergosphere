# Ergosphere

A spinning black hole, ray traced live in your browser: https://domcampese.github.io/ergosphere/

Drag to orbit, pinch or scroll to zoom, feed it a star, or fall in.

- **Curved light.** Each pixel integrates a null geodesic through the Kerr metric in Kerr-Schild coordinates, using Hamilton's equations with analytic gradients and a midpoint integrator.
- **A camera that obeys relativity.** The view is built from an orthonormal frame carried by the observer, so aberration and Doppler shift come from the maths. The coordinates stay regular at the horizon, so you can cross it.
- **Volumetric disk.** Blackbody colour from Planck's law, gravitational and Doppler shift, and differential rotation at Kerr orbital speeds.
- **A shredded star.** Up to 50,000 particles follow massive-particle geodesics on the GPU through transform feedback. They are splatted into a density and velocity map that the ray tracer then samples. Self-gravity is ignored, and a simple drag term settles the gas.
- **Post-processing.** HDR, temporal accumulation, bloom, ACES tone mapping and adaptive resolution.

Plain WebGL2 and JavaScript: no libraries, no build step. Open `index.html` to run it.

`shaders.js` holds the GPU code and `main.js` the engine.
