import { Component, type ReactNode } from 'react'

/**
 * Keeps one broken visual (a 3D scene, a diagram) from blanking the whole lesson: it shows a
 * short note instead, and the rest of the lesson (subtitles, controls) keeps working.
 */
export class Guard extends Component<{ children: ReactNode; what: string }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(err: unknown): void {
    console.error(`${this.props.what} failed: ${err instanceof Error ? err.message : String(err)}`)
  }

  render(): ReactNode {
    if (this.state.failed) return <p className="visual-error">Couldn't draw this {this.props.what}. The explanation continues below.</p>
    return this.props.children
  }
}
