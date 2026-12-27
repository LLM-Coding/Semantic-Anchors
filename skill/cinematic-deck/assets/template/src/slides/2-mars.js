// EXAMPLE SLIDE: replace it. The same scale, seen from above a town.
//   54.6 million km at the closest -> 1,286 m

const FAR = 1286

export default {
  title: 'Mars is at the other end of town',
  mood: 'dusk',
  beats: [
    {
      line: 'On this scale Mars never comes closer than 1.3 kilometres.',
      source: 'NASA Mars Fact Sheet: closest distance to Earth 54.6 million km',
      notes: 'Name a place that is 1.3 km from the room you are in.',
      seconds: 6,
      shot: { of: ['here', 'mars'], yaw: -38, pitch: 24, fill: 0.84 },
    },
  ],

  build({ THREE, kit, accent }) {
    kit.ground('#a9a08e')
    const block = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    const street = (x, z) => Math.abs(z) < 26 && x > -40 && x < FAR + 40
    kit.add(
      kit.many(block, 1500, (i) => {
        const x = -420 + (i % 50) * 44 + kit.scatter(i, 1) * 10
        const z = -640 + Math.floor(i / 50) * 44 + kit.scatter(i, 2) * 10
        if (street(x, z)) return null
        const height = 9 + 26 * kit.scatter(i, 3) ** 3
        const shade = ['#d8cbb6', '#c9b79c', '#e3d9c8', '#b9a88f'][
          Math.floor(kit.scatter(i, 4) * 4)
        ]
        return { at: [x, 0, z], size: [26, height, 26], color: shade }
      })
    )
    const way = kit.route(
      [
        [0, 0.5, 0],
        [FAR, 0.5, 0],
      ],
      accent,
      { width: 16, height: 2 }
    )
    const pin = (color) => {
      const group = new THREE.Group()
      group.add(kit.cylinder(4, 70, color))
      const head = kit.ball(16, color, { rough: 0.4 })
      head.position.y = 62
      group.add(head)
      return group
    }
    const here = kit.add(pin('#2f6f9f'), [0, 0, 0])
    const mars = kit.add(pin('#c1502e'), [FAR, 0, 0])

    return {
      parts: { here, mars },
      labels: [
        { text: 'Your globe', on: 'here', beats: 0, after: 0.6 },
        { text: 'Mars, 1.3 km', on: 'mars', beats: 0, after: 4.4, accent: true },
      ],
      update: (ctx) => way.draw(ctx.k(0, 1, 4.4)),
    }
  },
}
