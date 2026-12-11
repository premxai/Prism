/** One example per drawn visual: sketch, 3D, graph, diagram and molecule. */
import type { SampleLesson } from './samples'

export const VISUAL_SAMPLES: SampleLesson[] = [
  {
    id: 'sample-water-cycle',
    title: 'How the water cycle works',
    question: 'How does the water cycle work?',
    mode: 'sketch',
    think: 'It is something you can picture: draw the sea, sun and cloud, then move the water.',
    image: null,
    keywords: ['water', 'cycle', 'rain', 'cloud', 'evaporat', 'draw', 'sketch', 'picture', 'nature'],
    steps: [
      {
        say: 'Here is the sea, the land and the sun.',
        actions: [
          {
            type: 'sketch',
            parts:
              'sea water pos=32,61 size=64,16\nland poly pts=64,70 64,52 72,46 84,50 100,47 100,70 fill=#c8b48a color=#8b6b3a\nmtn mountain pos=86,38 size=26,22\nsun1 sun pos=12,11 size=13\ncloud1 cloud pos=55,13 size=26,14\ntitle text pos=50,4 text="THE WATER CYCLE" size=3.4'
          }
        ]
      },
      {
        say: 'The sun heats the sea, and water evaporates into the air.',
        actions: [
          {
            type: 'sketch_add',
            parts:
              'evap arrow pts=26,52 24,38 30,24 color=#3b82c4 flow=1\nevap_l label pos=10,34 to=24,38 text="evaporation" color=#3b82c4\nheat line pts=17,17 24,40 color=#e0a800 dashed=1'
          }
        ]
      },
      {
        say: 'It condenses into clouds, falls as rain, and runs back to the sea.',
        actions: [
          {
            type: 'sketch_add',
            parts:
              'r1 raindrop pos=60,26 size=2.4\nr2 raindrop pos=66,30 size=2.4\nr3 raindrop pos=72,26 size=2.4\nrain_l label pos=88,22 to=72,27 text="rain" color=#3b82c4\nrun arrow pts=80,50 70,55 60,57 color=#1f5f99 flow=1\nrun_l label pos=78,64 to=70,55 text="runoff" color=#3b82c4'
          },
          { type: 'sketch_op', op: 'highlight', target: 'cloud1' }
        ]
      }
    ]
  },
  {
    id: 'sample-heart',
    title: 'Inside the heart, in 3D',
    question: 'Show me the heart in 3D',
    mode: 'scene3d',
    think: 'Chambers are a shape in depth: build the heart, then cut it open.',
    image: null,
    keywords: ['heart', '3d', 'model', 'body', 'organ', 'ventricle', 'anatomy', 'engine'],
    steps: [
      {
        say: 'Here is the heart. The big chamber at the bottom is the left ventricle. Drag to turn it.',
        actions: [
          {
            type: 'scene',
            parts:
              'lv blob pos=0.45,-0.35,0 size=1.05,1.5,0.95 rot=0,0,-25 wall=0.22 color=#b8433c parent=heart\nrv blob pos=-0.55,-0.2,0.25 size=0.9,1.25,0.75 rot=0,0,20 wall=0.15 color=#c9504a parent=heart\nla blob pos=0.55,1.0,-0.35 size=0.7,0.55,0.6 wall=0.12 color=#d4675e parent=heart\nra blob pos=-0.65,1.05,-0.1 size=0.75,0.6,0.62 wall=0.12 color=#7f9bd1 parent=heart\naorta blob pts=0.15,0.9,0 0.25,2.0,0 -0.4,2.5,0 -1.0,2.0,0.1 size=0.32,0.28 wall=0.06 color=#c0392b parent=heart\npa blob pts=-0.3,0.8,0.4 -0.15,1.8,0.6 0.5,2.1,0.6 size=0.28,0.24 color=#5b7fb8 parent=heart\nsvc blob pts=-0.85,1.3,-0.1 -0.85,2.4,-0.1 size=0.22 color=#4a64b0 parent=heart\nlv_label label pos=1.6,-0.6,0.5 text="Left ventricle"\nra_label label pos=-1.6,1.1,0.3 text="Right atrium"'
          },
          { type: 'scene_op', op: 'highlight', target: 'lv' }
        ]
      },
      {
        say: 'Now it is sliced open, so you can see the hollow chambers inside.',
        actions: [{ type: 'scene_op', op: 'cutaway', target: 'all', tx: 0, ty: 0, tz: -1 }]
      }
    ]
  },
  {
    id: 'sample-parabola',
    title: 'What the a in a x squared does',
    question: 'What does a change in y = a x^2?',
    mode: 'graph',
    think: 'It is how a curve changes: plot it and give the student the slider.',
    image: null,
    keywords: ['graph', 'plot', 'curve', 'parabola', 'function', 'x^2', 'quadratic', 'change'],
    steps: [
      {
        say: 'This is y equals a times x squared, with a set to one.',
        actions: [{ type: 'plot', fns: [{ expr: 'a*x^2' }], xmin: -3, xmax: 3, sliders: [{ name: 'a', min: -2, max: 2, value: 1 }] }]
      },
      {
        say: 'Make a bigger and the curve gets steeper.',
        actions: [{ type: 'plot', fns: [{ expr: 'a*x^2' }], xmin: -3, xmax: 3, sliders: [{ name: 'a', min: -2, max: 2, value: 2 }] }]
      },
      {
        say: 'Make it negative and the curve turns upside down. Drag the slider and try it.',
        actions: [{ type: 'plot', fns: [{ expr: 'a*x^2' }], xmin: -3, xmax: 3, sliders: [{ name: 'a', min: -2, max: 2, value: -1 }] }]
      }
    ]
  },
  {
    id: 'sample-login',
    title: 'How a login check decides',
    question: 'How does this login work?',
    mode: 'diagram',
    think: 'Pure branching logic with no picture: a flowchart, built one decision at a time.',
    image: null,
    keywords: ['flowchart', 'flow', 'diagram', 'login', 'password', 'decision', 'process', 'steps', 'algorithm'],
    steps: [
      {
        say: 'It starts when you enter your password.',
        actions: [{ type: 'mermaid', code: 'flowchart LR\n  pw["Enter password"] --> ok{"Correct?"}' }]
      },
      { say: 'If it matches, you get the home page.', actions: [{ type: 'mermaid', code: 'ok -->|"yes"| home["Home page"]' }] },
      {
        say: 'If not, it counts the try and locks the account after three.',
        actions: [{ type: 'mermaid', code: 'ok -->|"no"| tries{"Third try?"}\n  tries -->|"no"| pw\n  tries -->|"yes"| lock["Lock account"]' }]
      }
    ]
  },
  {
    id: 'sample-caffeine',
    title: 'What a caffeine molecule looks like',
    question: 'Show me a caffeine molecule',
    mode: 'molecule',
    think: 'Its shape is the point: fetch the real structure and turn it.',
    image: null,
    keywords: ['molecule', 'caffeine', 'chemistry', 'atom', 'bond', 'compound', 'coffee'],
    steps: [
      {
        say: 'This is caffeine, built from two rings of carbon and nitrogen that share a side.',
        actions: [{ type: 'molecule', name: 'caffeine' }]
      },
      { say: 'The rings lie almost flat. Drag to see it edge on, and look for the two oxygen atoms in red.', actions: [] }
    ]
  }
]
