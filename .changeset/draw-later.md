---
"@map-worker/core": minor
---

Server plugins can draw images ahead with `host.drawLater`: into the cache, while the page asks for nothing. The option `maxAheadBytes` of the cache says how much memory these can take, and `isAhead` tells a cache of your own which they are.
