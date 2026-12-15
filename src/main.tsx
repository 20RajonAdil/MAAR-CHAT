import { Component, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

class Boundary extends Component<{ children: ReactNode }, { err: string }> {
  state = { err: '' }
  static getDerivedStateFromError(e: Error) { return { err: e.message } }
  render() {
    return this.state.err
      ? <main className="welcome"><h1>MAAR Chat</h1><p>Something went wrong: {this.state.err}</p></main>
      : this.props.children
  }
}
createRoot(document.getElementById('root')!).render(<Boundary><App /></Boundary>)
