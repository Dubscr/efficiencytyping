# Efficiency Typing

A minimal typing test that teaches proper touch typing. It shows which finger should press each key
on a standard US QWERTY keyboard and can use your webcam to check whether you actually used that finger.

**Live site:** https://dubscr.github.io/efficiencytyping/

## Features

- **Typing test.** 15 / 30 / 60 / 120 second tests with optional numbers and punctuation.
  Shows WPM, accuracy, CPM and raw WPM.
- **Finger guide.** Keyboard diagram coloured by finger, plus two hand diagrams. The next key and the
  finger to use are highlighted, including the correct (opposite-hand) Shift for capitals and symbols.
  The centre keys (`5 6 T Y G H B N`) count as correct with either index finger.
- **Camera finger check (optional).** Hand tracking tells you on every keypress whether you used the
  right finger, and the results include a per-finger report: typo rate, how often the right finger was
  used, and which finger you tend to use instead.
- **History.** Your last 100 results with personal bests, saved in your browser.
- Dark mode, and your settings are remembered between visits.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `tab` | Restart with new words |
| `esc` | Reset (in the setup window: go back a step / close) |
| `ctrl` + `backspace` | Delete the current word |

## Using the camera

1. Click **check my fingers** and allow camera access.
2. A setup window opens. Position the camera until it shows both hands are visible, then click
   **Start calibration** and type the sentence shown, slowly, with the correct fingers. From that the app
   learns where each key is in the camera image, how much delay your camera has, and which hand is which.
3. Check that the key outlines drawn on the video sit on your real keys, then click **Start typing**.
   Next time you can reuse the saved calibration.

Tips:

- The camera has to see your fingertips on the keys. A webcam angled down at the keyboard works best;
  with a laptop webcam, tilt the screen back. Good lighting helps.
- If you move the camera or keyboard, click **Recalibrate**. Small drift is corrected automatically
  while you type.
- When it can't clearly tell which finger was used, it says so instead of guessing.

### How the detection works

[MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)
finds 21 points on each hand in every video frame. Calibration fits a perspective mapping
(a homography) from the camera image to keyboard coordinates, and works out the camera delay and which
hand is which by trying each option and keeping the one that best matches the keys you typed. On each
keypress, the fingertip closest to the pressed key at that moment counts as the one that pressed it.
How sharply each finger dipped is used only to break near-ties.

### Privacy

Video is processed entirely in your browser and is never uploaded. The hand-tracking code and model
are downloaded from jsDelivr and Google's servers the first time you turn the camera on. Results,
settings and calibration are stored in your browser's `localStorage`.

## Running locally

There's no build step. The camera only works on `localhost` or HTTPS, so serve the folder rather than
opening the file directly:

```
python3 -m http.server 8000
```

then open http://localhost:8000.

## Deploying

The site is plain static files, so any static host works (it must use HTTPS for the camera).
This repo uses **GitHub Pages**: Settings → Pages → Deploy from a branch → `main` / `(root)`.
Every push to `main` updates the live site.

## Project structure

| File | What it does |
| --- | --- |
| `index.html` | Page layout |
| `style.css` | Styles, light/dark themes, finger colours |
| `layout.js` | QWERTY layout, finger assignments, key positions, word list |
| `app.js` | Typing test, results, finger guide, history, calibration flow |
| `camera.js` | Webcam, hand tracking, calibration maths and finger detection |
