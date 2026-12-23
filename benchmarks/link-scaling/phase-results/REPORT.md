# Linker phase timing report

Generated: 2026-12-23T06:45:47.697Z. Fresh Node.js process per trial; source reads and module loading excluded; profiler is synchronous and opt-in.

Parse mode: parallel, up to 4 workers.

Every +10 service point has one phase-profiled run. Control points 10, 80, 140, 180, 210, 220, 250 have three runs and report medians.

![Linker phase timings](phase-timings.svg)

![Secondary linker phase timings](secondary-phase-timings.svg)

## Finding

At 250 services, logical relationship materialization consumes 94.5 ms (1.2% of 7881.8 ms total). No operator implementation graph is built inside the relationship loop. The indexed graph is built once during completion in 60.0 ms.

Cold link time grows 15.8× while service count grows 25×. The other top-level phases at full scale are: parallel parsing 5151.7 ms, source classification 1.0 ms, snapshot build 1.5 ms, workspace 399.0 ms, deployment 57.2 ms, projections 582.3 ms, completion 1597.0 ms.

Inside logical relationship materialization, the remaining measured work is: endpoint snapshots 29.2 ms, operator implementation 25.4 ms, resolution and bookkeeping 39.9 ms.

## Measurements

| Services | Flows | Trials | Total ms | Parse ms | Classify ms | Workspace ms | Deployment ms | Logical ms | Rebuild graph ms | Projection ms | Complete ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 100 | 3 | 497.5 | 370.6 | 0.1 | 32.0 | 3.6 | 6.2 | 0.0 | 11.9 | 69.2 |
| 20 | 200 | 1 | 808.5 | 571.9 | 0.1 | 62.0 | 6.7 | 9.4 | 0.0 | 22.2 | 133.8 |
| 30 | 300 | 1 | 1064.6 | 738.3 | 0.1 | 71.3 | 8.4 | 13.6 | 0.0 | 36.3 | 193.9 |
| 40 | 400 | 1 | 1416.0 | 951.6 | 0.2 | 109.1 | 11.2 | 18.0 | 0.0 | 51.2 | 271.8 |
| 50 | 500 | 1 | 1695.9 | 1167.9 | 0.2 | 98.9 | 12.4 | 21.6 | 0.0 | 61.0 | 329.9 |
| 60 | 600 | 1 | 1943.6 | 1327.0 | 0.2 | 110.3 | 16.0 | 26.1 | 0.0 | 75.0 | 385.4 |
| 70 | 700 | 1 | 2333.8 | 1596.8 | 0.3 | 146.2 | 18.0 | 28.7 | 0.0 | 92.6 | 447.4 |
| 80 | 800 | 3 | 2517.9 | 1725.3 | 0.3 | 148.2 | 20.0 | 32.3 | 0.0 | 108.1 | 487.5 |
| 90 | 900 | 1 | 2963.4 | 2020.1 | 0.3 | 185.5 | 22.8 | 38.2 | 0.0 | 126.6 | 566.1 |
| 100 | 1000 | 1 | 3248.8 | 2193.4 | 0.4 | 200.8 | 24.6 | 41.3 | 0.0 | 147.4 | 636.8 |
| 110 | 1100 | 1 | 3637.7 | 2438.0 | 0.4 | 194.7 | 26.9 | 43.6 | 0.0 | 172.0 | 757.5 |
| 120 | 1200 | 1 | 3876.3 | 2634.3 | 0.5 | 211.1 | 30.8 | 47.8 | 0.0 | 192.2 | 754.7 |
| 130 | 1300 | 1 | 4232.6 | 2834.0 | 0.5 | 230.7 | 31.8 | 51.7 | 0.0 | 217.6 | 861.3 |
| 140 | 1400 | 3 | 4382.1 | 2933.9 | 0.7 | 241.5 | 34.1 | 55.4 | 0.0 | 241.7 | 880.4 |
| 150 | 1500 | 1 | 4765.9 | 3175.4 | 0.5 | 245.1 | 35.8 | 59.0 | 0.0 | 266.2 | 978.7 |
| 160 | 1600 | 1 | 4951.6 | 3329.5 | 0.6 | 253.7 | 38.2 | 60.5 | 0.0 | 287.3 | 976.6 |
| 170 | 1700 | 1 | 5422.1 | 3596.3 | 0.6 | 275.6 | 39.0 | 63.1 | 0.0 | 316.1 | 1125.7 |
| 180 | 1800 | 3 | 5676.2 | 3773.8 | 0.7 | 297.2 | 41.9 | 69.4 | 0.0 | 348.5 | 1136.9 |
| 190 | 1900 | 1 | 5882.1 | 3841.1 | 0.6 | 315.2 | 44.0 | 71.5 | 0.0 | 372.2 | 1231.7 |
| 200 | 2000 | 1 | 6215.4 | 4150.1 | 1.1 | 317.9 | 44.6 | 74.4 | 0.0 | 398.7 | 1222.0 |
| 210 | 2100 | 3 | 6627.3 | 4346.5 | 0.8 | 350.5 | 49.1 | 79.9 | 0.0 | 450.3 | 1352.1 |
| 220 | 2200 | 3 | 6927.3 | 4560.1 | 0.8 | 391.8 | 50.7 | 84.2 | 0.0 | 486.6 | 1385.8 |
| 230 | 2300 | 1 | 7394.3 | 4846.7 | 1.0 | 371.7 | 52.7 | 87.8 | 0.0 | 512.4 | 1515.1 |
| 240 | 2400 | 1 | 7684.7 | 5017.0 | 0.8 | 394.6 | 56.5 | 89.0 | 0.0 | 561.3 | 1558.5 |
| 250 | 2500 | 3 | 7881.8 | 5151.7 | 1.0 | 399.0 | 57.2 | 94.5 | 0.0 | 582.3 | 1597.0 |

Raw profiler events and call counts are in [raw.json](raw.json); selected phase medians are in [summary.csv](summary.csv).
