import { useEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'

function ScrollToTop() {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()
  const isFirstLoad = useRef(true)

  useEffect(() => {
    if (isFirstLoad.current) {
      isFirstLoad.current = false
      return
    }
    // On Back/Forward (POP) the browser restores the scroll position;
    // scrolling to the top would lose the player's place.
    if (navigationType !== 'POP') {
      window.scrollTo(0, 0)
    }
    // Move focus to the new page's heading so screen readers announce
    // the page and keyboard navigation starts from there.
    document.querySelector('h1')?.focus({ preventScroll: true })
  }, [pathname, navigationType])

  return null
}

export default ScrollToTop
