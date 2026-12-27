// EXAMPLE SLIDE: replace it. It shows shots, labels, a handle and motion that runs both ways.
// One place: a hall. A globe of 30 cm stands for the Earth.
//   Earth 12,742 km across   -> 0.30 m
//   Moon   3,475 km across   -> 0.082 m
//   384,400 km between them  -> 9.05 m, room for 30 Earths

const EARTH = 0.3
const MOON = 0.082
const GAP = 9.05
const ROOM = 30

export default {
  title: 'The Moon is nine metres away',
  mood: 'day',
  beats: [
    {
      line: 'Shrink the Earth to a globe of thirty centimetres.',
      source: 'NASA Earth Fact Sheet: mean radius 6,371 km',
      notes: 'Show the size with your hands. Wait until everybody has seen it.',
      seconds: 4,
      shot: { of: 'earth', yaw: 28, pitch: 10, fill: 0.62 },
    },
    {
      line: 'Then the Moon is a ball of eight centimetres, nine metres away.',
      source: 'NASA Moon Fact Sheet: mean radius 1,737 km, distance 384,400 km',
      notes: 'Let the audience guess the distance before you press the key.',
      seconds: 5,
      shot: { of: ['earth', 'moon'], yaw: 16, pitch: 11, fill: 0.86 },
    },
    {
      line: 'Thirty Earths fit into the gap.',
      source: 'Calculated: 384,400 km / 12,742 km = 30.2',
      notes: 'Drag the handle back to one globe, then fill the gap again.',
      seconds: 6,
      shot: { of: ['earth', 'moon', 'row'], yaw: -24, pitch: 17, fill: 0.88 },
    },
  ],

  // The handle sits on a line in the scene. Its value runs from 0 to 1 and arrives as ctx.handle.
  handle: {
    beat: 2,
    label: 'Number of Earths in the gap',
    from: [0, 0, 0.75],
    to: [GAP, 0, 0.75],
    value: (ctx) => ctx.k(2, 1, 5),
    text: (v) => `${Math.round(v * ROOM)} Earths`,
  },

  build({ THREE, kit, accent }) {
    kit.ground('#c4b79f')

    const globe = (radius, color) => {
      const group = new THREE.Group()
      group.add(kit.ball(radius, color, { rough: 0.45 }))
      return group
    }
    const earth = kit.add(globe(EARTH / 2, '#2f6f9f'), [0, 0, 0])
    const moon = kit.add(globe(MOON / 2, accent), [GAP, 0, 0])

    const sphere = new THREE.SphereGeometry(EARTH / 2, 40, 28).translate(0, EARTH / 2, 0)
    const row = kit.add(kit.many(sphere, ROOM, () => null, '#7fa3ba', { rough: 0.5 }))

    kit.add(kit.person('#42505e'), [1.6, 0, -1.7])
    kit.add(kit.person('#5a4a42'), [6.9, 0, -2.3])

    return {
      parts: { earth, moon, row },
      labels: [
        { text: '30 cm', on: 'earth', beats: 0, after: 1.8, accent: true },
        { text: 'Earth', on: 'earth', beats: 1 },
        { text: 'Moon, 8 cm', on: 'moon', beats: [1, 2], after: 2.4, accent: true },
      ],
      update(ctx) {
        const filled = Math.round(ctx.handle * ROOM) * (ctx.beat === 2 ? 1 : 0)
        row.arrange((i) => (i < filled ? { at: [(i + 0.5) * (GAP / ROOM), 0, 0] } : null))
        earth.visible = filled === 0 || ctx.beat < 2
      },
    }
  },
}
