/* ==========================================================================
   AURA SKY — Project Data & Media Configuration
   Edit floor availability (booked: true/false), prices, map labels, or
   drop-in media file paths right here.
   ========================================================================== */

const MEDIA_CONFIG = {
  // Drop your transition videos inside aura-sky/assets/ with these names,
  // or attach them live using the "Media Setup" drawer in the app.
  video1: {
    label: 'Video 1 — Map → Building',
    path: 'assets/video1.mp4',
    title: 'Approaching Aura Sky Residences',
    eyebrow: 'Aerial Fly-In · Video 1'
  },
  video2: {
    label: 'Video 2 — Building → Floor Plan',
    path: 'assets/video2.mp4',
    title: 'Entering 3D Floor Plan',
    eyebrow: 'Interior Descent · Video 2'
  },
  // Default auto-load paths for 360° HDRI renders (supports .hdr, .jpg, .png, .webp)
  // App will automatically probe these paths on load.
  hdri: {
    living: ['assets/hdri/living-room.hdr', 'assets/hdri/living-room.jpg', 'assets/hdri/living-room.png', 'assets/hdri/living-room.webp'],
    kitchen: ['assets/hdri/kitchen.hdr', 'assets/hdri/kitchen.jpg', 'assets/hdri/kitchen.png'],
    dining: ['assets/hdri/dining.hdr', 'assets/hdri/dining.jpg', 'assets/hdri/dining.png'],
    bedroom1: ['assets/hdri/bedroom-1.hdr', 'assets/hdri/bedroom-1.jpg', 'assets/hdri/bedroom-1.png'],
    bedroom2: ['assets/hdri/bedroom-2.hdr', 'assets/hdri/bedroom-2.jpg', 'assets/hdri/bedroom-2.png'],
    balcony: ['assets/hdri/balcony.hdr', 'assets/hdri/balcony.jpg', 'assets/hdri/balcony.png'],
    bath: ['assets/hdri/bathroom.hdr', 'assets/hdri/bathroom.jpg', 'assets/hdri/bathroom.png']
  }
};

// Building parcel center and polygon on Drone_00000.png (1920 x 1080)
const PROJECT_SITE = {
  name: 'Aura Sky',
  center: { x: 958, y: 544 },
  parcelPolygon: '896,492 1020,492 1020,596 896,596',
  haloPolygon: '882,478 1034,478 1034,610 882,610'
};

// Landmarks on Drone_00000.png (1920 x 1080)
const MAP_LANDMARKS = [
  {
    id: 'metro-station',
    type: 'transit',
    icon: 'M',
    title: 'Central Metro Station',
    subtitle: '180 m · 2 min walk',
    tag: 'Rapid Transit',
    x: 985,
    y: 266,
    routeTo: { x: 958, y: 492 },
    desc: 'Direct pedestrian access to the elevated metro station linking major IT hubs, central business districts, and the airport express line.'
  },
  {
    id: 'highway',
    type: 'road',
    isRoadLabel: true,
    icon: 'H',
    title: 'Express Highway',
    subtitle: '400 m · Signal-free',
    tag: 'Primary Corridor',
    x: 425,
    y: 455,
    routeTo: { x: 896, y: 544 },
    desc: 'Multi-lane arterial express highway running along the western corridor for fast cross-city commutes and direct highway ramp access.'
  },
  {
    id: 'civic-plaza',
    type: 'place',
    icon: 'C',
    title: 'Civic & Tech Plaza',
    subtitle: '240 m · 3 min walk',
    tag: 'Commercial Hub',
    x: 1425,
    y: 660,
    routeTo: { x: 1020, y: 560 },
    desc: 'Grade-A commercial offices, cafés, and daily retail plazas situated immediately east of the Aura Sky green courtyard.'
  },
  {
    id: 'sports-complex',
    type: 'place',
    icon: 'S',
    title: 'Tennis & Sports Complex',
    subtitle: '320 m · 4 min walk',
    tag: 'Recreation',
    x: 755,
    y: 890,
    routeTo: { x: 910, y: 596 },
    desc: 'Championship tennis courts and open training grounds nestled within the tree-lined southern leisure belt.'
  },
  {
    id: 'central-park',
    type: 'place',
    icon: 'P',
    title: 'Central Park Grounds',
    subtitle: '360 m · 5 min walk',
    tag: 'Green Space',
    x: 1055,
    y: 192,
    routeTo: { x: 970, y: 492 },
    desc: 'Expansive landscaped open meadow across the metro corridor ideal for morning walks, cycling, and weekend gatherings.'
  },
  {
    id: 'park-ride',
    type: 'transit',
    icon: 'R',
    title: 'Park & Ride Hub',
    subtitle: '280 m · 4 min walk',
    tag: 'Transit Parking',
    x: 190,
    y: 325,
    routeTo: { x: 896, y: 520 },
    desc: 'Public transit parking plaza and feeder bus bay serving the elevated metro station and express highway junction.'
  },
  {
    id: 'greenfield',
    type: 'place',
    icon: 'N',
    title: 'Greenfield Enclave',
    subtitle: 'Residential District',
    tag: 'Neighborhood',
    x: 1585,
    y: 215,
    routeTo: { x: 1020, y: 505 },
    desc: 'Established low-rise residential neighborhood bringing quiet tree-canopied streets and community schools nearby.'
  }
];

// Subtle corridor text label aligned with the elevated metro tracks
const CORRIDOR_LABELS = [
  { text: 'Elevated Metro Line', x: 1530, y: 392 }
];

/* Floor slab generator for full_building_00088.png (1920 x 1080).
   Matches the exact isometric tower perspective verified against the render. */
function lerp(a, b, t) {
  return a + (b - a) * t;
}

function buildFloorPolygon(floorNumber) {
  // Floor 10 is top (index 0), Floor 1 is bottom (index 9)
  const idx = 10 - floorNumber;
  const t0 = idx / 10;
  const t1 = (idx + 1) / 10;

  // Measured corners across the 3 primary facade vertices:
  // P0: Outer left edge of balcony slab
  // P1: Center front corner pillar of curtain wall
  // P2: Far-right edge of building
  const slab = (t) => ({
    l: { x: Math.round(lerp(722, 732, t)), y: Math.round(lerp(194, 888, t)) },
    m: { x: Math.round(lerp(1013, 1013, t)), y: Math.round(lerp(240, 954, t)) },
    r: { x: Math.round(lerp(1168, 1146, t)), y: Math.round(lerp(198, 892, t)) }
  });

  const top = slab(t0);
  const bot = slab(t1);
  return {
    points: `${top.l.x},${top.l.y} ${top.m.x},${top.m.y} ${top.r.x},${top.r.y} ${bot.r.x},${bot.r.y} ${bot.m.x},${bot.m.y} ${bot.l.x},${bot.l.y}`,
    spine: { x1: top.m.x, y1: top.m.y, x2: bot.m.x, y2: bot.m.y },
    labelAnchor: { x: top.l.x - 16, y: Math.round((top.l.y + bot.l.y) / 2) }
  };
}

// Tower Inventory — flip `booked: true/false` to update red/green highlights live!
const FLOORS = [
  { floor: 10, unit: 'AS-1001', booked: true,  config: '2 BHK Penthouse', area: '1,560 sq.ft', price: '₹1.72 Cr', facing: 'North-West Corner' },
  { floor: 9,  unit: 'AS-0901', booked: false, config: '2 BHK + Balcony', area: '1,480 sq.ft', price: '₹1.58 Cr', facing: 'West Park View' },
  { floor: 8,  unit: 'AS-0801', booked: false, config: '2 BHK + Balcony', area: '1,480 sq.ft', price: '₹1.52 Cr', facing: 'West Park View' },
  { floor: 7,  unit: 'AS-0701', booked: true,  config: '2 BHK + Balcony', area: '1,480 sq.ft', price: '₹1.48 Cr', facing: 'West Park View' },
  { floor: 6,  unit: 'AS-0601', booked: true,  config: '2 BHK + Balcony', area: '1,480 sq.ft', price: '₹1.44 Cr', facing: 'West Park View' },
  { floor: 5,  unit: 'AS-0501', booked: false, config: '2 BHK + Balcony', area: '1,480 sq.ft', price: '₹1.41 Cr', facing: 'Metro & City View' },
  { floor: 4,  unit: 'AS-0401', booked: false, config: '2 BHK + Balcony', area: '1,480 sq.ft', price: '₹1.38 Cr', facing: 'Metro & City View' },
  { floor: 3,  unit: 'AS-0301', booked: true,  config: '2 BHK + Balcony', area: '1,480 sq.ft', price: '₹1.35 Cr', facing: 'Garden Courtyard' },
  { floor: 2,  unit: 'AS-0201', booked: false, config: '2 BHK + Balcony', area: '1,480 sq.ft', price: '₹1.32 Cr', facing: 'Garden Courtyard' },
  { floor: 1,  unit: 'AS-0101', booked: false, config: '2 BHK + Deck',    area: '1,510 sq.ft', price: '₹1.29 Cr', facing: 'Entry Avenue' }
].map((f) => ({ ...f, geometry: buildFloorPolygon(f.floor) }));

// Room overlays on floor_blan_00188.png (1920 x 1080)
const ROOMS = [
  {
    id: 'living',
    name: 'Living Room',
    shortName: 'Living Room',
    featured: true,
    directTo360: true, // Clicking Living Room jumps straight into the 360° HDRI viewer
    tag: 'Featured 360° HDRI',
    dimensions: "22' × 15' · 330 sq.ft",
    points: '480,424 785,424 785,762 468,762',
    pin: { x: 635, y: 592 },
    desc: 'Sunlit corner lounge with floor-to-ceiling sliding glass opening onto the private balcony, light oak plank flooring, and seamless flow into the dining foyer.'
  },
  {
    id: 'kitchen',
    name: 'Modular Kitchen',
    shortName: 'Kitchen',
    featured: false,
    directTo360: false,
    tag: 'Utility & Culinary',
    dimensions: "13' × 11' · 143 sq.ft",
    points: '508,162 818,162 820,418 500,418',
    pin: { x: 662, y: 295 },
    desc: 'L-shaped walnut and matte white cabinetry with a central breakfast island, built-in chimney hob, stone counters, and cross-ventilating exterior window.'
  },
  {
    id: 'dining',
    name: 'Dining & Foyer',
    shortName: 'Dining',
    featured: false,
    directTo360: false,
    tag: 'Social Core',
    dimensions: "14' × 12' · 168 sq.ft",
    points: '788,420 1096,418 1094,762 788,762',
    pin: { x: 942, y: 590 },
    desc: 'Welcoming central gallery connecting the main entry vestibule, kitchen pass-through, living room, and six-seater dining bay bathed in natural light.'
  },
  {
    id: 'bedroom1',
    name: 'Bedroom 1 (Master)',
    shortName: 'Bedroom 1',
    featured: false,
    directTo360: false,
    tag: 'Private Suite',
    dimensions: "14' × 13' · 182 sq.ft",
    points: '1100,162 1415,162 1424,420 1100,420',
    pin: { x: 1265, y: 292 },
    desc: 'Generous north-east master suite featuring a recessed wardrobe niche, wide clerestory glazing, warm hardwood floors, and quiet acoustic separation.'
  },
  {
    id: 'bedroom2',
    name: 'Bedroom 2',
    shortName: 'Bedroom 2',
    featured: false,
    directTo360: false,
    tag: 'Guest / Family Suite',
    dimensions: "14' × 12' · 168 sq.ft",
    points: '1100,424 1426,424 1438,762 1098,762',
    pin: { x: 1265, y: 596 },
    desc: 'Bright secondary bedroom with afternoon sun shadows, full-height closet space, and flexible layout suited for a guest suite or executive home office.'
  },
  {
    id: 'balcony',
    name: 'Private Balcony',
    shortName: 'Balcony',
    featured: false,
    directTo360: false,
    tag: 'Outdoor Deck',
    dimensions: "21' × 6' · 126 sq.ft",
    points: '470,795 1082,795 1082,952 465,952',
    pin: { x: 760, y: 874 },
    desc: 'Deep glass-balustrade sit-out deck extending off the living room with space for twin lounge chairs, cafe table, and architectural planters.'
  },
  {
    id: 'bath',
    name: 'Bathroom & Core',
    shortName: 'Bath',
    featured: false,
    directTo360: false,
    tag: 'Services',
    dimensions: "11' × 8' · 88 sq.ft",
    points: '822,162 1096,162 1096,412 822,412',
    pin: { x: 960, y: 280 },
    desc: 'Walk-in glass shower enclosure, wall-hung fixtures, vanity counter, and concealed elevator lobby core separating wet services from living areas.'
  }
];
