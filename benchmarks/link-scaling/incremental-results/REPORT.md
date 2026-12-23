# Incremental graph-change scenarios

Generated: 2026-12-23T06:47:17.897Z

Each scenario edits one source in the full 250-service repository after a cold session has been created. Values are medians of 3 independent processes. The baseline has 3516 sources, 2500 flows, 7620 elements, 20764 edges, and 14310 projected edges.

![Incremental scenario times](scenario-times.svg)

| Scenario | Median, ms | Support sources | Relinked sources | Final edges | Projected edges | Edge delta | Deployment, ms | Projections, ms | Inspection, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| component-attribute | 66.5 | 3 | 1 | 20764 | 14310 | +0 / -0 / ~0 | 0.3 | 0.0 | 0.0 |
| relationship-topology | 4056.5 | 1016 | 1 | 20764 | 14310 | +16 / -16 / ~0 | 52.7 | 581.2 | 20.9 |
| environment-attribute | 56.9 | 2 | 1 | 20764 | 14310 | +0 / -0 / ~0 | 0.0 | 0.0 | 0.1 |
| environment-projection | 7624.0 | 1016 | 251 | 20514 | 14060 | +0 / -250 / ~0 | 48.7 | 521.5 | 24.9 |

The attribute scenario changes only environment metadata. Relationship and projection scenarios change graph topology and therefore use the conservative global invalidation path. Raw trials and every recorded phase are in [raw.json](raw.json).
