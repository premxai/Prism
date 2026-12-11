/**
 * Example lessons shown in the gallery. Two annotate walkthroughs over real-looking screenshots
 * and two whiteboard derivations, so a visitor sees what the product does before they share
 * anything. Also used as the offline demo when no model key is available.
 */
import type { Mode } from './lesson'
import { VISUAL_SAMPLES } from './samplesVisual'

export interface SampleLesson {
  id: string
  title: string
  question: string
  mode: Mode
  think: string
  image: string | null
  /** Words that make this example the closest answer when the model cannot be reached. */
  keywords: string[]
  steps: { say: string; actions: Record<string, unknown>[] }[]
}

/**
 * The closest example to a question, for when the live model is unreachable: a stranger should
 * see one lesson that answers something like what they asked, not a random placeholder.
 */
export function pickSample(question: string, aspect = 1.6): SampleLesson {
  const q = question.toLowerCase()
  let best = SAMPLES[0]
  let bestScore = -Infinity
  for (const sample of SAMPLES) {
    let score = sample.keywords.reduce((n, k) => n + (q.includes(k) ? 2 : 0), 0)
    if (/solve|simplify|derive|integral|equation|slope|calculus|algebra/.test(q) && sample.mode === 'whiteboard') score += 1
    if (/explain|what is|why|click|code|function|stuck|error/.test(q) && sample.mode === 'annotate') score += 1
    if (aspect > 1.9 && sample.mode === 'annotate') score += 0.5
    if (aspect < 1.15 && sample.mode === 'whiteboard') score += 0.5
    if (score > bestScore) {
      bestScore = score
      best = sample
    }
  }
  return best
}

export const SAMPLES: SampleLesson[] = [
  {
    id: 'sample-budget',
    title: 'Why is this cell #DIV/0!',
    question: 'Why is this cell showing #DIV/0?!',
    mode: 'annotate',
    think: 'The error is already on screen: point at the two cells the formula divides.',
    image: `${import.meta.env.BASE_URL}samples/budget.png`,
    keywords: ['div/0', 'div', 'spreadsheet', 'excel', 'formula', 'cell', 'rate', 'budget', 'sheet', 'error', 'hours'],
    steps: [
      {
        say: 'That error is a division by zero. The rate column divides spend by hours, and this July row has no hours at all.',
        actions: [
          { type: 'circle', x: 1100, y: 356, w: 116, h: 34 },
          { type: 'underline', x: 671, y: 356, w: 26, h: 28 }
        ]
      },
      {
        say: 'With nothing to divide by, the formula cannot produce a rate, so the spreadsheet shows the error instead of a number.',
        actions: [{ type: 'underline', x: 953, y: 104, w: 46, h: 26, label: 'Rate' }]
      },
      {
        say: 'Put the hours in first, or wrap the formula in IFERROR so a zero shows a dash until real hours land.',
        actions: [{ type: 'arrow', from: [676, 421], to: [960, 374] }]
      },
      {
        say: 'Once July has hours, the rate fills in by itself and the rest of the quarter stays comparable.',
        actions: [{ type: 'underline', x: 901, y: 356, w: 96, h: 28, label: '$8,050' }]
      }
    ]
  },
  {
    id: 'sample-code',
    title: 'What this checkout function does',
    question: 'Explain this function to me',
    mode: 'annotate',
    think: 'Read it line by line, underlining each line as it is explained.',
    image: `${import.meta.env.BASE_URL}samples/code.png`,
    keywords: ['code', 'function', 'javascript', 'typescript', 'tax', 'line', 'variable', 'constant', 'loop', 'reduce', 'cart', 'checkout', 'bug'],
    steps: [
      {
        say: 'Line three fixes the sales tax rate as a constant, so nothing else in the file can quietly change it.',
        actions: [{ type: 'underline', x: 337, y: 178, w: 44, h: 26, label: 'TAX' }]
      },
      {
        say: 'Total is the function that adds up a cart. It starts a running tax figure at zero.',
        actions: [{ type: 'underline', x: 430, y: 234, w: 56, h: 26, label: 'total' }]
      },
      {
        say: 'For every item it adds that item price times the rate, so the tax collects over the whole cart.',
        actions: [{ type: 'underline', x: 409, y: 318, w: 96, h: 26, label: 'item.price' }]
      },
      {
        say: 'At the end it adds every price again and starts the sum at the tax, so the total comes out in one number.',
        actions: [
          { type: 'underline', x: 691, y: 374, w: 36, h: 26 },
          { type: 'arrow', from: [700, 350], to: [700, 366] }
        ]
      }
    ]
  },
  {
    id: 'sample-equation',
    title: 'Solve 2x + 3 = 11',
    question: 'Solve 2x + 3 = 11',
    mode: 'whiteboard',
    think: 'Undo the operations one at a time, writing one line per move.',
    image: null,
    keywords: ['solve', 'equation', 'algebra', '2x', 'x =', 'find x', 'linear'],
    steps: [
      { say: 'Start with the equation exactly as it was given.', actions: [{ type: 'board_write', latex: '2x + 3 = 11' }] },
      {
        say: 'Subtract three from both sides to get the x term alone.',
        actions: [{ type: 'board_write', latex: '2x = 8' }]
      },
      { say: 'Now divide both sides by two.', actions: [{ type: 'board_write', latex: 'x = 4' }] },
      {
        say: 'Check it: two times four is eight, plus three is eleven. It works.',
        actions: [
          { type: 'board_write', latex: '2(4) + 3 = 11' },
          { type: 'board_draw', shape: 'box', x: 4, y: 34, x2: 40, y2: 48 }
        ]
      }
    ]
  },
  {
    id: 'sample-derivative',
    title: 'Where the power rule comes from',
    question: 'Why is the derivative of x squared 2x?',
    mode: 'whiteboard',
    think: 'Show the difference quotient and let the h disappear; the rule falls out.',
    image: null,
    keywords: ['derivative', 'slope', 'x squared', 'x^2', 'power rule', 'calculus', 'differentiate', 'limit'],
    steps: [
      { say: 'Take the simplest curve there is, x squared.', actions: [{ type: 'board_write', latex: 'f(x) = x^2' }] },
      {
        say: 'The derivative is the slope between two nearby points, so build that fraction.',
        actions: [{ type: 'board_write', latex: '\\frac{f(x+h) - f(x)}{h}' }]
      },
      {
        say: 'Expand the top and the x squared cancels, leaving two x h plus h squared.',
        actions: [{ type: 'board_write', latex: '\\frac{(x+h)^2 - x^2}{h} = \\frac{2xh + h^2}{h}' }]
      },
      {
        say: 'Divide the h out, then let h shrink to nothing.',
        actions: [{ type: 'board_write', latex: '= 2x + h \\to 2x' }]
      },
      {
        say: 'So the slope at any point is twice x. That is the power rule, seen rather than memorised.',
        actions: [{ type: 'board_write', latex: "f'(x) = 2x" }]
      }
    ]
  },
  ...VISUAL_SAMPLES
]
