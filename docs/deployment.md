# Deployment

Deployment models map logical systems and containers to physical infrastructure and describe how logical relationships travel between their concrete deployments.

The model has four parts:

- environments own deployments, infrastructure, and routes;
- deployment profiles place systems and containers into deployments;
- routes project logical relationships onto physical paths;
- component routes describe direct use of storage, observability, brokers, and other supporting components.

Components and code inherit the deployment of their containing container. Model an independently deployed responsibility as a separate container or service.

## Environments and deployments

An `environment` is a physical namespace such as a region, account, cluster estate, or data center. Keep each environment in its own source file.

```insight
environment eu
    name = Europe
    region = eu-central-1

deployment production
    name = Production
```

Projects normally define the infrastructure slots supplied by each deployment:

```insight
extend type Deployment
    required Compute compute
    required Storage database
    Broker events
    NetworkConnection publicGateway
```

`required` slots are checked on every concrete deployment, not on the
`environment` header. Each deployment fills its slots with concrete
infrastructure:

```insight
environment eu
    name = Europe

deployment production
    compute:
        compute kubernetes
            name = Production Kubernetes

    database:
        storage postgres
            name = PostgreSQL

    events:
        broker kafka
            name = Kafka

    publicGateway:
        networkConnection public_gateway
            name = Public gateway
```

The same environment may contain several schemes, such as `production` and `test`. A deployment reference therefore includes both parts:

```insight
production from eu
```

When deployment families need different contracts, derive separate deployment
types and give each one a constructor. The environment type does not need to
change:

```insight
define type ApplicationDeployment of Deployment
    constructor applicationDeployment
    required Compute compute

define type AnalyticsDeployment of Deployment
    constructor analyticsDeployment
    required Storage warehouse
```

An inventory can then use `applicationDeployment production` and
`analyticsDeployment reporting` under the same environment. A profile's
`appliesTo` references select those concrete deployments, so `runsOn` and
`uses` are resolved against the selected deployment's actual type.

Projects created before deployment-owned slot contracts may declare slots on
`Environment` or an environment subtype. The linker still accepts that form
and validates required legacy slots on each deployment, but new models should
put the contract on `Deployment` or one of its descendants.

## Infrastructure nesting and placement

Nest infrastructure to express physical ownership:

```insight
compute kubernetes
    name = Kubernetes

    infrastructureComponent ingress
        name = Traefik ingress
```

Use `runsOn:` between concrete infrastructure components:

```insight
compute kubernetes
    name = Kubernetes
    runsOn:
        cloud_provider
```

An anonymous `_` component cannot be referenced. Give infrastructure a stable id when another declaration must address it.

## Deployment profiles

A deployment profile places logical systems and containers into one or more deployments:

```insight
context commerce

deploymentProfile regional_service
    appliesTo:
        production from eu
        production from us

    runsOn compute
    uses database
    uses events
```

`runsOn` selects the hosting slot. `uses` selects supporting infrastructure. Every deployment in `appliesTo` must provide compatible values for the referenced slots.

An empty `deployment:` list declares no actions. Choose one deployment level per system. To deploy the whole system, put the deployment actions on the system. To place its containers or services separately, put the actions on those elements and leave the system’s deployment empty. Mixing the two levels is a linking error, even if they select different environments. When the system is deployed as a whole, routes to and from its containers use the system’s placement. C2 shows the container named on the wire. Deployment views show the system in the environment selected by the route.

For example, to deploy a service:

```insight
service backend
    name = Backend API
    deployment:
        uses regional_service
```

Several profiles may be applied to one element when their deployment sets do not overlap. Selecting the same concrete deployment through two profiles is an error.

## Shared databases and other infrastructure

For a database shared by every service in a region, put the regional database in the deployment’s `database` slot and select `uses database` in the common profile. Each service connects to the database in its own deployment. For one central database across regions, select its concrete inventory id, for example `uses postgres from central`.

When a service owns several database clusters, give each use an alias that describes the data it stores. Other services can share a specific cluster in each deployment. In this example the `regional` profile places both services in EU and US and supplies their compute placement.

```insight
system commerce
    name = Commerce

    service orders
        name = Orders
        deployment:
            uses regional
            uses database as orderLedger
                name = Order ledger cluster
            uses database as audit
                name = Audit cluster

    service worker
        name = Worker
        deployment:
            uses regional
            shares orderLedger from orders
```

In EU, Orders and Worker share the EU order ledger cluster. In US, they share the US order ledger cluster. Only Orders uses the audit cluster in each deployment. An alias names a use within its owner. Renaming the database’s display label leaves the reference intact.

With a single use of the slot on the owner, `shares database from orders` also works. With multiple uses of that slot, select one by alias. Every deployment of the consumer must contain the owner and the selected binding. A missing or ambiguous binding produces a diagnostic on the declaration.

A system deployed as a whole can own a database shared with a different system or its containers. For sharing among sibling containers, one container owns the database and the others reference it, as Worker does above.

AIQ exposes the alias of a customized resource as `binding`, its owner's canonical id as `bindingOwner`, and the original inventory id as `cloneOf`. This query lists the services that use the order ledger in each deployment.

```aiq
MATCH (db:Storage)
WHERE db.binding = 'orderLedger' AND db.bindingOwner = 'commerce/orders'
MATCH (service:Service)
WHERE db IN service.uses
RETURN TABLE elementId(service) AS consumer, db.cloneOf AS inventory
```

## Routes for logical relationships

A logical relationship chooses a named route:

```insight
service frontend
    links:
        -> backend
            technology = HTTPS, REST
            description = Calls the backend API
            deployment:
                route clusterLocal
```

Routes are declared in environments. The same route name may have a different implementation in every environment:

```insight
route clusterLocal
    outbound:
        $from originalLink $to
```

`$from` and `$to` are the logical relationship endpoints. `originalLink` preserves the logical operator and its attributes, including `technology`, `description`, `call`, and `via`. `connectTo` creates an ordinary physical segment.

Use `in <environment>` on a wire to select where it takes a route. For example, a service deployed in several environments can use a partner gateway in two of them and the public gateway everywhere else.

```insight
deployment:
    route partnerGateway in eu
    route partnerGateway in latam
    route publicGateway
```

An explicit selection takes precedence over the default regardless of line order. Omit the default to project the wire only in the listed environments. For a LATAM-only call, a single `route partnerGateway in latam` is sufficient. Each selected environment must implement its chosen route.

The available environments come from the effective deployments of the element declaring the wire. For an actor without its own deployment, they come from the target. This rule also applies when the physical request runs in reverse, as with a Prometheus scrape. Inside the route body, `in` on a path endpoint still specifies where that endpoint lives.

A route has these sections:

- `outbound` describes the path leaving the current deployment;
- `transit` describes optional intermediate hops;
- `inbound` describes the path entering the destination deployment.

At least one of `outbound` or `inbound` is required. `transit` is optional. Sections are connected in their written order.

### Gateway route

```insight
route publicInbound
    inbound:
        $from originalLink cdn
        cdn connectTo loadBalancer
            technology = HTTPS
        loadBalancer connectTo ingress
            technology = HTTP
        ingress connectTo $to
```

Infrastructure names in a route resolve against the deployment inventory of the environment that owns the route. Nested components such as `cdn`, `loadBalancer`, and `ingress` may be used directly.

### Cross-environment route

Use `in` to move the route cursor to another environment:

```insight
environment us
    name = United States

route macroRegion
    outbound:
        $from originalLink $to

    transit:
        $from connectTo tgw in eu_central_1
        tgw connectTo $to

    inbound:
        $from connectTo tgw in latam
        tgw connectTo privateGateway
        privateGateway originalLink $to
```

The short form selects the matching deployment id in another environment:

```insight
tgw connectTo privateGateway in latam
```

Use the long form when the destination deployment has a different id or must be explicit:

```insight
tgw connectTo privateGateway in production from latam
```

Once a rule changes the cursor, following unqualified infrastructure terms in that section use the selected deployment. Repeating `in` is allowed. A qualifier must appear before an infrastructure reference whose placement depends on it.

The final `$to` must be deployed in the selected destination. Archinsight reports an error instead of guessing another placement or producing a Cartesian set of relationships.

### Broadcast route

Broadcast is explicit: write one physical branch for every intended destination.

```insight
route broadcast
    outbound:
        $from originalLink $to in latam
        $from originalLink $to in eu_central_1
        $from originalLink $to in mena
```

Archinsight does not infer local-first, nearest-region, macro-region, or global-routing behavior. Route names such as `clusterLocal`, `macroRegion`, and `global` are project vocabulary; their meaning comes entirely from their environment implementations.

### Asynchronous route

`$from` always means the input of the current section, even when it appears on the right. This allows a consumer-owned asynchronous relationship to describe producer-to-broker-to-consumer data movement:

```insight
route events
    inbound:
        $to connectTo broker
        broker originalLink $from
```

Several `originalLink` rules are allowed when the logical relationship must remain visible on more than one physical segment. Each occurrence keeps the same logical provenance and attributes.

## Routes on infrastructure components

An infrastructure component can declare its own `route:`. When a deployed element uses that component, the route describes how they connect. A service can use the database cluster as a single resource. When the diagram needs to show the primary, its replicas, and the direction of replication, model those details in the cluster’s infrastructure projection.

```insight
storage postgres
    name = PostgreSQL
    route:
        $from originalLink $this
```

`$from` is the logical element using the infrastructure. `$this` is the selected infrastructure component. `$to` is not available in an infrastructure projection.

For a local connection, put the arrows directly under `route:`. Use sections when the path crosses deployments or needs several phases. For a directly used component from 3.1.x, rename `projection:` to `route:` and translate its `source` and `target` prefixes to the intended placements. An earlier 3.2 preview with unprefixed component rules needs only the field rename.

```insight
storage reporting_database
    name = Reporting database
    route:
        outbound:
            $from connectTo privateGateway
            privateGateway connectTo $this
        transit:
            $from connectTo tgw in eu_central_1
            tgw connectTo $this
        inbound:
            $from originalLink $this in production from eu_central_1
```

When adjacent sections meet at the same physical endpoint, the linker emits
`ROUTE_REDUNDANT_JUNCTION` and joins the path at that endpoint. If an internal
target has no placement anywhere, the linker reports it once on the wire.

Routes are the only way to deploy a logical relationship. Infrastructure slots are still selected with `uses` on deployment profiles and logical elements; they are not selected with `uses` inside a wire deployment block.

## Deployment views

The editor provides two deployment detail levels:

- D1 (`deployment-system`) folds containers and internal infrastructure into deployed systems across all relevant environments;
- D2 (`deployment-container`) shows containers, services, and infrastructure in one selected environment.

The CLI exposes the same views:

```shell
archinsight query . -s storefront.ai -v deployment-system --format json
archinsight environments . -s storefront.ai --format json
archinsight query . -s storefront.ai -v deployment-container --environment eu --format json
```

The older `deployment` view remains available for a complete container-level graph across relevant environments.

A route is resolved once for every applicable source deployment. D2 shows the selected environment and keeps remote endpoints required by cross-environment paths as external participants. D1 contracts the physical path while preserving the logical relationship and its metadata.

## Diagnostics

Common route errors explain the unresolved assumption directly:

- the named route is not declared in an applicable environment;
- neither endpoint provides an effective deployment;
- an endpoint is not placed in the required deployment;
- `$to` has no deployment matching an `in` qualifier;
- a destination has several ambiguous matching deployments;
- a section does not connect to its required boundary;
- an infrastructure term is referenced before its environment can be determined;
- a relationship deployment uses an action other than `route <name>`.

Warnings about missing relationship deployment begin only after a project uses relationship deployment modeling. Logical relationships without a route remain valid in logical views but are absent from deployment views.

## Deployment entities

| Entity | Constructor | Purpose |
| --- | --- | --- |
| `Environment` | `environment` | Physical namespace and inventory. |
| `Deployment` | `deployment` | Concrete scheme inside an environment. |
| `InfrastructureComponent` | `infrastructureComponent` | General physical or managed resource. |
| `Compute` | `compute` | Runtime host or execution platform. |
| `Storage` | `storage` | Database, bucket, volume, or other stateful resource. |
| `Broker` | `broker` | Message broker or event infrastructure. |
| `NetworkConnection` | `networkConnection` | Network infrastructure used by routes. |
| `Route` | `route` | Environment-owned implementation of a logical relationship path. |
| `DeploymentProfile` | `deploymentProfile` | Reusable logical placement and infrastructure selection. |
| `Projection` | `projection` | Value type of the infrastructure component’s `route:` attribute. |

## Validation

Run the project link before trusting a deployment view:

```shell
archinsight link .
```

Then inspect D1, every relevant D2 environment, and any important cross-environment path. A clean logical model does not by itself prove that every route chooses the intended destination or that its physical labels are sufficient for readers.
