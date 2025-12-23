# Dream Technologies – Floorplan Layout (Next.js + NestJS + RTK Query)

This is a minimal but production-minded implementation of a floorplan layout editor:
- **NestJS API** that generates 3 layout variants from `exterior_walls` + `rooms_to_layout`
- **Next.js web app** that visualizes rooms, walls, and **doors** (first-class) and lets you drag doors along walls
- A simple, defendable **slicing-based** layout algorithm (not over-engineered)

## Tech Stack
- Frontend: Next.js (App Router) + Redux Toolkit + RTK Query
- Backend: NestJS
- Shared types: `@dream/shared` (compiled once before dev)

---

## Quick Start

### Prerequisites
- Node.js 18+ (recommended)
- npm 9+

### Install
From repo root:

```bash
npm install
```

### Run (dev)
This will build the shared package and then start API + Web:

```bash
npm run dev
```

- Web: http://localhost:3000
- API: http://localhost:3001

---

## API Endpoints

### `GET /sample`
Returns a sample payload (boundary + rooms_to_layout) so you can test quickly.

### `POST /layout/generate`
Generates layout variants.

**Body**
```json
{
  "exterior_walls": { "points": [{ "x": 0, "y": 0 }, { "x": 25, "y": 0 }, { "x": 25, "y": 25 }, { "x": 0, "y": 25 }] },
  "rooms_to_layout": { "bedrooms": 2, "bathrooms": 2, "living": 1, "kitchen": 1, "study": 1 },
  "variantCount": 3
}
```

---

## Notes / Assumptions
- The generator currently assumes the boundary is a **rectangle**. If it isn't, we take a bounding box and include a warning in the response.
- Rooms are rectangles aligned to axes (intentionally: makes walls/doors robust and editable).
- Doors are generated via a small MST over adjacency, then can be dragged along the wall in the UI.

---

## Next Steps (if more time)
- Support non-rectangular polygon boundaries with true clipping
- Add interior obstacles (columns, shafts)
- Add wall thickness, swing arcs, and door collision checks
- Better constraints: privacy, plumbing clustering, daylight, circulation widths
