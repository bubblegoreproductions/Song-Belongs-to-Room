/* The same room manifest as room.json, so index.html also opens straight from disk. */
window.RR_ROOM = {
  "format": "room-remembers/room",
  "formatVersion": 1,
  "id": "the-room-remembers",
  "revision": 1,
  "title": "The Room Remembers",
  "artist": "Brice Frillici",
  "release": "Song Belongs To Room",
  "credits": [
    {
      "role": "Interactive work",
      "name": "Brice Frillici"
    },
    {
      "role": "Music",
      "name": "Demo composition (placeholder until the artist's recordings are imported)"
    }
  ],
  "demoComposition": true,
  "composition": "demo-composition-1",
  "spotifyUrl": "",
  "mode": "stems",
  "artwork": {
    "room": {
      "src": "media/room-demo.svg",
      "width": 1600,
      "height": 1000,
      "demo": true
    },
    "cover": null
  },
  "floor": [
    [
      0.225,
      0.49
    ],
    [
      0.78,
      0.49
    ],
    [
      0.975,
      0.83
    ],
    [
      0.975,
      0.965
    ],
    [
      0.025,
      0.965
    ],
    [
      0.025,
      0.83
    ]
  ],
  "depthScale": 1.6,
  "start": {
    "x": 0.42,
    "y": 0.8
  },
  "sources": [
    {
      "id": "voice",
      "name": "Voice",
      "object": "Chair",
      "x": 0.335,
      "y": 0.7,
      "stand": {
        "x": 0.4,
        "y": 0.79
      },
      "levelDb": 0,
      "near": 0.07,
      "range": 0.45,
      "farDb": -30,
      "media": {
        "demo": "voice"
      }
    },
    {
      "id": "guitar",
      "name": "Guitar",
      "object": "Amplifier",
      "x": 0.728,
      "y": 0.7,
      "stand": {
        "x": 0.66,
        "y": 0.8
      },
      "levelDb": -1,
      "near": 0.07,
      "range": 0.42,
      "farDb": -32,
      "media": {
        "demo": "guitar"
      }
    },
    {
      "id": "rhythm",
      "name": "Pencil and tin",
      "object": "Worktable",
      "x": 0.375,
      "y": 0.41,
      "stand": {
        "x": 0.4,
        "y": 0.53
      },
      "levelDb": -2,
      "near": 0.06,
      "range": 0.5,
      "farDb": -36,
      "media": {
        "demo": "rhythm"
      }
    },
    {
      "id": "tone",
      "name": "Window tone",
      "object": "Window",
      "x": 0.6625,
      "y": 0.255,
      "stand": {
        "x": 0.56,
        "y": 0.5
      },
      "levelDb": 2,
      "near": 0.3,
      "range": 0.68,
      "farDb": -40,
      "media": {
        "demo": "tone"
      }
    }
  ],
  "master": {
    "media": null,
    "positions": [
      {
        "id": "chair",
        "label": "Chair",
        "x": 0.4,
        "y": 0.76,
        "trimDb": 0,
        "amount": 0
      },
      {
        "id": "window",
        "label": "Window",
        "x": 0.58,
        "y": 0.52,
        "trimDb": 0,
        "amount": 0.7
      },
      {
        "id": "amp",
        "label": "Amplifier",
        "x": 0.68,
        "y": 0.78,
        "trimDb": 0,
        "amount": 0.7
      },
      {
        "id": "table",
        "label": "Worktable",
        "x": 0.4,
        "y": 0.54,
        "trimDb": 0,
        "amount": 0.7
      }
    ]
  },
  "reference": null,
  "excerpt": null
};
