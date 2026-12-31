# Scribble GP

Draw one line on paper. It folds up into a 3D race track, and you race on it.

- Cross your own line and you get a bridge.
- Your best lap comes back as a ghost car.
- The link contains the track and the ghost, so a friend can race against you. Nothing is stored on a server.

Steer with the arrow keys or A/D, brake and drift with down or space, restart with R. On a phone, hold the left or right side of the screen, or both to brake.

## Run it

There is no build step. Serve the folder with any web server:

    python3 -m http.server 8412

`npm test` lets a robot drive eight awkward drawings and checks that each one can be finished.

After changing a script or the stylesheet, run `npm run stamp`. It updates the file versions in `index.html`, so browsers do not keep an old copy. `npm test` fails if you forget.

There are no model or image files. The car, the paper, the trees and the desk are built and painted in code when the page opens.

MIT licensed. Uses [three.js](https://threejs.org) (MIT), included in `vendor/`.
