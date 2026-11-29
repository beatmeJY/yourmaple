// 게임 원본 포탈 프레임과 기준점. 숨은 포탈도 기본 표시합니다.
export const PORTAL_ART = {
  "normal": [
    {
      "src": "img/portals/normal-0.png",
      "w": 87,
      "h": 182,
      "ox": 43,
      "oy": 173,
      "delay": 100
    },
    {
      "src": "img/portals/normal-1.png",
      "w": 85,
      "h": 182,
      "ox": 43,
      "oy": 173,
      "delay": 100
    },
    {
      "src": "img/portals/normal-2.png",
      "w": 87,
      "h": 201,
      "ox": 44,
      "oy": 193,
      "delay": 100
    },
    {
      "src": "img/portals/normal-3.png",
      "w": 88,
      "h": 201,
      "ox": 43,
      "oy": 193,
      "delay": 100
    },
    {
      "src": "img/portals/normal-4.png",
      "w": 87,
      "h": 217,
      "ox": 42,
      "oy": 209,
      "delay": 100
    },
    {
      "src": "img/portals/normal-5.png",
      "w": 86,
      "h": 217,
      "ox": 42,
      "oy": 209,
      "delay": 100
    },
    {
      "src": "img/portals/normal-6.png",
      "w": 85,
      "h": 256,
      "ox": 41,
      "oy": 248,
      "delay": 100
    },
    {
      "src": "img/portals/normal-7.png",
      "w": 84,
      "h": 255,
      "ox": 42,
      "oy": 246,
      "delay": 100
    }
  ],
  "hidden": [
    {
      "src": "img/portals/hidden-0.png",
      "w": 104,
      "h": 118,
      "ox": 44,
      "oy": 115,
      "delay": 100
    },
    {
      "src": "img/portals/hidden-1.png",
      "w": 109,
      "h": 120,
      "ox": 44,
      "oy": 117,
      "delay": 100
    },
    {
      "src": "img/portals/hidden-2.png",
      "w": 127,
      "h": 121,
      "ox": 61,
      "oy": 118,
      "delay": 100
    },
    {
      "src": "img/portals/hidden-3.png",
      "w": 127,
      "h": 122,
      "ox": 62,
      "oy": 119,
      "delay": 100
    },
    {
      "src": "img/portals/hidden-4.png",
      "w": 123,
      "h": 121,
      "ox": 61,
      "oy": 118,
      "delay": 100
    },
    {
      "src": "img/portals/hidden-5.png",
      "w": 112,
      "h": 120,
      "ox": 55,
      "oy": 117,
      "delay": 100
    },
    {
      "src": "img/portals/hidden-6.png",
      "w": 100,
      "h": 120,
      "ox": 50,
      "oy": 117,
      "delay": 100
    }
  ]
};

export function portalFrame(kind, elapsed = 0) {
  const frames = PORTAL_ART[kind] ?? PORTAL_ART.normal;
  const total = frames.reduce((sum, frame) => sum + frame.delay, 0);
  let time = ((elapsed % total) + total) % total;
  for (const frame of frames) { if (time < frame.delay) return frame; time -= frame.delay; }
  return frames[0];
}

// 동작 종류(t)와 외형은 별개다. 저장된 외형(h)을 우선하고, 없으면 보임(v)만 사용한다.
export function isHiddenPortal(portal) {
  return typeof portal.h === "boolean" ? portal.h : portal.v === false;
}
