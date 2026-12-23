# Cold link scaling results

Generated: 2026-12-23T06:42:44.748Z

Host: Apple M5 Max, 18 logical CPUs, 36.0 GiB RAM, v24.18.0, darwin/arm64.

Each point is the median of 3 independent cold links in fresh Node.js processes followed by one edit to a single component file. Source files are loaded before timing. Peak RSS includes the language runtime and loaded source strings; the final column subtracts RSS immediately before linking to expose the linker's approximate memory footprint.

Parse mode: parallel, up to 4 workers.

![Link scaling](scaling.svg)

## Summary

- Full scale (250 services): 3516 files, 154,516 lines, 2,500 flows, 7,620 linked elements, 20,764 linked edges.
- Median cold link time grows from 505.5 ms to 7974.9 ms.
- Median one-file incremental link time grows from 29.6 ms to 91.3 ms; at full scale it reparses 1 and relinks 1 source with 3 direct support sources.
- Median peak RSS grows from 278.8 MiB to 1744.8 MiB.
- Ordinary least-squares slope across all points: 31.34 ms/service and 5.97 MiB/service. Use the plotted curve, not only the slope, to spot nonlinear growth.

## Measurements

| Services | Sources | Flows | Elements | Edges | Median cold link, ms | Median incremental link, ms | Incremental support sources | Peak RSS, MiB | Link RSS delta, MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 156 | 100 | 420 | 668 | 505.5 | 29.6 | 3 | 278.8 | 193.4 |
| 20 | 296 | 200 | 720 | 1448 | 708.3 | 30.8 | 3 | 373.5 | 287.7 |
| 30 | 436 | 300 | 1020 | 2308 | 1058.0 | 34.2 | 3 | 524.3 | 435.9 |
| 40 | 576 | 400 | 1320 | 3168 | 1325.9 | 32.4 | 3 | 547.6 | 458.1 |
| 50 | 716 | 500 | 1620 | 3980 | 1587.4 | 34.9 | 3 | 569.0 | 478.4 |
| 60 | 856 | 600 | 1920 | 4808 | 1874.0 | 37.1 | 3 | 626.6 | 534.0 |
| 70 | 996 | 700 | 2220 | 5668 | 2133.5 | 38.4 | 3 | 687.3 | 594.5 |
| 80 | 1136 | 800 | 2520 | 6496 | 2474.4 | 40.3 | 3 | 816.8 | 717.6 |
| 90 | 1276 | 900 | 2820 | 7356 | 2803.0 | 43.6 | 3 | 937.6 | 837.9 |
| 100 | 1416 | 1000 | 3120 | 8168 | 3059.2 | 47.9 | 3 | 1000.3 | 896.7 |
| 110 | 1556 | 1100 | 3420 | 9028 | 3382.2 | 48.1 | 3 | 1021.7 | 914.7 |
| 120 | 1696 | 1200 | 3720 | 9872 | 3785.1 | 56.3 | 3 | 1042.7 | 937.0 |
| 130 | 1836 | 1300 | 4020 | 10716 | 4086.5 | 55.6 | 3 | 1118.1 | 1006.1 |
| 140 | 1976 | 1400 | 4320 | 11528 | 4486.3 | 58.8 | 3 | 1228.4 | 1114.1 |
| 150 | 2116 | 1500 | 4620 | 12372 | 4567.3 | 54.8 | 3 | 1252.6 | 1137.0 |
| 160 | 2256 | 1600 | 4920 | 13216 | 4945.9 | 60.8 | 3 | 1260.4 | 1143.7 |
| 170 | 2396 | 1700 | 5220 | 14076 | 5241.8 | 64.9 | 3 | 1266.9 | 1148.1 |
| 180 | 2536 | 1800 | 5520 | 14904 | 5719.6 | 65.3 | 3 | 1347.5 | 1225.0 |
| 190 | 2676 | 1900 | 5820 | 15716 | 5900.1 | 70.8 | 3 | 1432.7 | 1307.7 |
| 200 | 2816 | 2000 | 6120 | 16576 | 6284.5 | 68.3 | 3 | 1439.7 | 1312.3 |
| 210 | 2956 | 2100 | 6420 | 17404 | 6541.3 | 82.9 | 3 | 1519.0 | 1388.4 |
| 220 | 3096 | 2200 | 6720 | 18264 | 6978.4 | 80.4 | 3 | 1679.6 | 1548.9 |
| 230 | 3236 | 2300 | 7020 | 19076 | 7333.5 | 77.6 | 3 | 1726.9 | 1591.6 |
| 240 | 3376 | 2400 | 7320 | 19904 | 7653.4 | 79.0 | 3 | 1709.8 | 1571.8 |
| 250 | 3516 | 2500 | 7620 | 20764 | 7974.9 | 91.3 | 3 | 1744.8 | 1605.8 |

Raw trials are in [raw.json](raw.json); machine-readable medians and ranges are in [summary.csv](summary.csv).
