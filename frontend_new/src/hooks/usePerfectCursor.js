import { PerfectCursor } from "perfect-cursors"
import * as React from "react"

export function usePerfectCursor(cb, point) {
  const [pc] = React.useState(() => new PerfectCursor(cb))

  React.useLayoutEffect(() => {
    if (point) pc.addPoint(point)
  }, [pc, point])

  React.useLayoutEffect(() => {
    return () => pc.dispose()
  }, [pc])

  const onPointChange = React.useCallback(
    p => pc.addPoint(p),
    [pc]
  )

  return onPointChange
}
