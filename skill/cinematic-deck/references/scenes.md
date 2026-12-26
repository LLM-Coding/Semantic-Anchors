# Writing a scene

A slide is one file in `src/slides/` with one default export. `src/slides/1-distance.js` is a complete example.

```js
export default {
  title: 'Shown only if the scene fails',
  mood: 'day', // day, dusk, night, studio
  beats: [
    {
      line: 'One sentence, two rows at most.',
      source: 'Who says so, and the figure', // leave it out if there is nothing to prove
      notes: 'What the speaker says here.',
      seconds: 4, // length of the animation; the speaker can wait as long as they like
      shot: { of: 'ship', yaw: 25, pitch: 12, fill: 0.7 },
    },
  ],
  handle: { … }, // on at least one slide of the deck
  build({ THREE, scene, kit, accent }) {
    // create everything once
    return { parts: { ship }, labels: [ … ], update(ctx) { … } }
  },
}
```

## The one rule: `update` sets, it never adds

`update(ctx)` runs for every picture, forward, backward and in any order. It has to give everything that moves its final value from `ctx` alone.

```js
ship.position.x = 40 * ctx.k(1, 0.5, 3) // right
ship.position.x += 0.1 // wrong: the beat cannot run backward, and the check fails
crane.visible = ctx.beat >= 1 // right: say it for every beat, not only for the one that changes it
```

| `ctx` | |
|---|---|
| `beat`, `t` | index of the beat, counted from 0, and seconds since it began |
| `k(beat, from, to)` | 0 before the seconds `from` to `to` of that beat, 1 after them, eased in between. In later beats it stays 1. `to` must not lie after the end of the beat |
| `handle` | value of the handle, 0 to 1 |
| `idle` | seconds since the start, for motion without meaning, such as a flag. Never put information on it |

## Shots: one camera move per beat

`shot.of` names a part, or several in a list, that `build` returned in `parts`. The engine puts the scene into the final state of the beat, measures these parts, and places the camera so that they fill `fill` of the picture below the line. You never guess a distance. During the beat the camera travels there from the shot before.

- `yaw` turns around the subject, `pitch` lifts the camera, both in degrees. A pitch of 8 to 15 is the height of a person's eyes, 25 to 40 is an overview.
- Change the distance from beat to beat: a wide shot, then one part of it. That is what makes it look like a film.
- The first beat needs a `shot`. A later beat without one keeps the camera still; use that when only the scene should move.
- `open: { of, yaw, pitch, fill }` on the slide sets where the first move starts. Without it, the camera moves in a little.
- `shot: { at: [x, y, z], look: [x, y, z] }` sets a camera by hand.

A part that is hidden at the end of its beat cannot be measured; the scene then fails with a message.

## Labels

`{ text, on: 'ship', beats: 1, after: 1.5, accent: true }` stands on a stem on top of the part, in beat 1, from second 1.5. Instead of `on`, use `at: [x, y, z]` or `at: (ctx) => [x, y, z]`. `beats` takes a list for several beats, such as `[1, 2]`; `after` counts in the first of them. While the part or a group around it is hidden, the label is hidden, too. `text` may be a function of `ctx`, for a number that counts up. One label per beat carries the accent.

Three labels per picture are enough. If the check reports an overlap, move one with `at` or show them one after the other.

## The handle

The handle is for the one quantity the audience should feel. It has to move something in the scene; the engine never lets it turn the camera. Let it run next to the thing it changes; the shot of its beat takes in the whole way.

```js
handle: {
  beat: 2,
  label: 'Number of boxes on the ship', // for screen readers
  from: [0, 0, 5], to: [40, 0, 5], // the line in the scene along which it moves
  value: (ctx) => ctx.k(2, 1, 4), // where it stands while nobody holds it
  text: (v) => `${Math.round(v * 58)} boxes`,
}
```

## The kit

Sizes are metres; use the real ones. Everything stands on its base, so `[x, 0, z]` is on the ground.

| | |
|---|---|
| `kit.ground(color)` | endless ground |
| `kit.water(color)` | endless moving water that mirrors the sky |
| `kit.add(thing, [x, y, z], turn)` | puts a thing into the scene and returns it |
| `kit.box([w, h, d], color, look)`, `kit.ball(r, …)`, `kit.cylinder(r, h, …)` | solids with shadows. `look` is `{ rough, metal, glow }` |
| `kit.solid(geometry, color, look)` | any three.js geometry: extruded shapes, lathes |
| `kit.person(color)` | figure of 1.75 m, for scale |
| `kit.many(geometry, count, place, color)` | hundreds of copies in one draw call. `place(i)` returns `{ at, turn, size, color }`, or `null` for a hidden copy. Call `.arrange(place)` in `update` to change them |
| `kit.route(points, color, { width })` | a band along points. `.draw(k)` shows its first part, `.pointAt(k)` returns a point on it |
| `kit.scatter(i, salt)` | fixed pseudo-random number for index `i`, 0 to 1 |
| `kit.material(color, look)` | the material alone |

Build bigger things from these in a `THREE.Group`. Give a thing three or four parts and one correct proportion; that reads better than twenty details. Put parts that several slides share into `src/parts.js`.

## Showing numbers

- **A comparison** is two things at true scale next to each other, not two figures. Label both.
- **A share** is a field of 100 things of which some carry the accent.
- **An amount** is that many things, with `kit.many`. Up to about 5,000 are no problem.
- **A change** is one thing that grows, shrinks, fills or empties in front of the audience.
- **A distance** is a route with something at both ends.

## Colour and light

The accent marks what the line talks about, and nothing else. Everything else stays in quiet colours of one family. Light, mist and shadows come with the mood. Give each place its own: a deck in which every slide is `day` looks like one long slide. `dusk` is the most cinematic, `studio` the calmest for sizes and comparisons. All four are bright enough for a projector. If the check still calls a picture dark, the things in it are too dark: lighten them.
