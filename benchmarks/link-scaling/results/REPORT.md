# Cold link scaling results

Generated: 2026-12-23T07:39:12.498Z

Host: Apple M5 Max, 18 logical CPUs, 36.0 GiB RAM, v24.18.0, darwin/arm64.

Each point is the median of 3 independent cold links in fresh Node.js processes followed by one edit to a single component file. Source files are loaded before timing. Peak RSS includes the language runtime and loaded source strings; the final column subtracts RSS immediately before linking to expose the linker's approximate memory footprint.

Parse mode: parallel, up to 4 workers.

![Link scaling](scaling.svg)

## Summary

- Full scale (250 services): 3516 files, 154,516 lines, 2,500 flows, 7,620 linked elements, 20,764 linked edges.
- Median cold link time grows from 444.7 ms to 7230.7 ms.
- Median one-file incremental link time grows from 26.0 ms to 75.9 ms; at full scale it reparses 1 and relinks 1 source with 3 direct support sources.
- Median peak RSS grows from 291.8 MiB to 1930.5 MiB.
- Ordinary least-squares slope across all points: 28.60 ms/service and 5.99 MiB/service. Use the plotted curve, not only the slope, to spot nonlinear growth.

## Measurements

| Services | Sources | Flows | Elements | Edges | Median cold link, ms | Median incremental link, ms | Incremental support sources | Peak RSS, MiB | Link RSS delta, MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 156 | 100 | 420 | 668 | 444.7 | 26.0 | 3 | 291.8 | 205.2 |
| 20 | 296 | 200 | 720 | 1448 | 691.2 | 27.8 | 3 | 376.7 | 289.6 |
| 30 | 436 | 300 | 1020 | 2308 | 944.7 | 30.8 | 3 | 531.2 | 444.6 |
| 40 | 576 | 400 | 1320 | 3168 | 1227.7 | 31.3 | 3 | 549.1 | 460.3 |
| 50 | 716 | 500 | 1620 | 3980 | 1468.8 | 33.8 | 3 | 566.8 | 476.3 |
| 60 | 856 | 600 | 1920 | 4808 | 1746.3 | 36.6 | 3 | 642.8 | 551.3 |
| 70 | 996 | 700 | 2220 | 5668 | 2046.2 | 36.5 | 3 | 707.5 | 611.4 |
| 80 | 1136 | 800 | 2520 | 6496 | 2344.1 | 40.9 | 3 | 776.6 | 678.3 |
| 90 | 1276 | 900 | 2820 | 7356 | 2542.7 | 40.7 | 3 | 964.9 | 865.4 |
| 100 | 1416 | 1000 | 3120 | 8168 | 2821.3 | 42.7 | 3 | 1000.2 | 896.9 |
| 110 | 1556 | 1100 | 3420 | 9028 | 3143.9 | 44.9 | 3 | 1016.5 | 909.9 |
| 120 | 1696 | 1200 | 3720 | 9872 | 3376.7 | 48.0 | 3 | 1040.0 | 931.0 |
| 130 | 1836 | 1300 | 4020 | 10716 | 3739.4 | 50.9 | 3 | 1110.1 | 1000.3 |
| 140 | 1976 | 1400 | 4320 | 11528 | 4054.1 | 56.2 | 3 | 1233.9 | 1119.7 |
| 150 | 2116 | 1500 | 4620 | 12372 | 4308.9 | 53.7 | 3 | 1242.3 | 1126.3 |
| 160 | 2256 | 1600 | 4920 | 13216 | 4623.3 | 54.9 | 3 | 1280.8 | 1164.0 |
| 170 | 2396 | 1700 | 5220 | 14076 | 4914.7 | 57.8 | 3 | 1260.6 | 1141.3 |
| 180 | 2536 | 1800 | 5520 | 14904 | 5218.0 | 61.9 | 3 | 1302.3 | 1180.5 |
| 190 | 2676 | 1900 | 5820 | 15716 | 5459.1 | 60.2 | 3 | 1436.4 | 1311.5 |
| 200 | 2816 | 2000 | 6120 | 16576 | 5853.0 | 66.8 | 3 | 1511.2 | 1384.0 |
| 210 | 2956 | 2100 | 6420 | 17404 | 6005.2 | 65.3 | 3 | 1524.7 | 1396.2 |
| 220 | 3096 | 2200 | 6720 | 18264 | 6333.3 | 69.1 | 3 | 1519.9 | 1387.6 |
| 230 | 3236 | 2300 | 7020 | 19076 | 6732.2 | 69.2 | 3 | 1676.2 | 1540.7 |
| 240 | 3376 | 2400 | 7320 | 19904 | 6936.9 | 72.6 | 3 | 1702.4 | 1564.8 |
| 250 | 3516 | 2500 | 7620 | 20764 | 7230.7 | 75.9 | 3 | 1930.5 | 1792.9 |

Raw trials are in [raw.json](raw.json); machine-readable medians and ranges are in [summary.csv](summary.csv).
