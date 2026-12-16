# Efficiency Typing

A minimal typing test with a finger guide (standard US QWERTY touch-typing layout) and optional
camera-based checking that you're pressing each key with the right finger.

## Run

The camera only works on `localhost` or https, so serve the folder:

```
python3 -m http.server 8000
```

then open http://localhost:8000.

## Features

- 15 / 30 / 60 / 120 second tests, optional numbers and punctuation
- WPM, accuracy, CPM, raw WPM; results saved in History (stored in your browser)
- Keyboard diagram coloured by finger, with the next key + finger (and the correct Shift) highlighted
- Camera mode: hand tracking (MediaPipe, runs locally) detects which finger pressed each key and
  reports per-finger accuracy. Video never leaves your device.
- `tab` restart, `esc` reset, dark mode

## Camera tips

- **Calibrate.** The first time you turn the camera on, you'll be asked to type two short sentences
  slowly with the correct fingers. From that the app learns where each key is in the camera image
  (a perspective mapping), how much delay your camera has, and which hand is which. After that, the
  finger closest to the pressed key at the moment you press it counts as the one that pressed it.
  The key grid it learned is drawn over the camera view, so you can see whether it lines up.
- If you move the camera or the keyboard, click **recalibrate**. Small drift is corrected
  automatically while you type.
- The camera has to see your fingertips on the keys. A webcam angled down at the keyboard works best;
  a laptop webcam usually needs the screen tilted back. Good lighting helps.
