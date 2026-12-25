# Flows

An architecture diagram answers a structural question: which systems,
containers, and components can interact? A flow answers a behavioral question:
how does one concrete scenario move through that architecture?

For example, a C2 diagram may show a relationship from a web application to a
backend service. That arrow alone does not say which user action invokes it,
what the backend calls next, how the result returns, or which alternative path
is used when something fails. A flow adds this missing sequence while keeping
the logical architecture unchanged.

Flows are useful when you want to:

- follow a user action from the interface to its final result;
- understand an API request, scheduled job, or other external trigger;
- see the order and direction in which existing relationships are used;
- describe conditions, loops, and reusable parts of a scenario;
- connect interactions to their implementation in source code;
- inspect the same scenario on logical and deployment diagrams.

A flow is therefore not C4's next level. It is an additional view across the
logical model: C1-C3 describe the available structure, while flows explain how
that structure participates in behavior.

A flow with [local C1-C3 participants](#flow-local-participants) can be
authored and rendered before a logical or deployment model exists.

## A first flow

The following flow describes opening a project. It begins with a user action,
passes through the frontend and backend, loads data from a repository, and
ends with the project displayed to the user:

```insight
flow open_project
    name = Open a project
    description = Loads a selected project into the workspace

import user from context archinsight
import workspace_page from context archinsight
import api from context archinsight
import repository from context archinsight

user -> workspace_page
    description = Selects a project

workspace_page -> api
    codeSource = src/project-session-controller.ts
    codeSymbol = loadProject
    description = Requests the selected project

api -> repository
    description = Loads the project

api <- repository
    description = Returns the project

workspace_page <- api
    description = Opens the project workspace

user <- workspace_page
    description = Displays the opened project
```

Read the source from top to bottom. The header names the scenario. The import
block makes existing architectural elements available as participants. Each
following interaction is one ordered step. The arrowhead shows the direction
of each call, return, or message.

Archinsight generates step identities and display numbers automatically. The
author writes the scenario, not bookkeeping identifiers.

## Starting a flow

For user-facing behavior, the most useful starting point is usually a user
action in the frontend. Start with the actor and follow the action until the
user can observe the result:

```text
user -> frontend -> API -> application components -> result -> user
```

Not every scenario begins in a UI. Other common entry points are:

- an API endpoint called by another system;
- a scheduled or cron-triggered job;
- an incoming event or message;
- a transition from another flow.

Choose the real trigger. Beginning at an arbitrary internal component makes it
hard for a reader to understand why the scenario runs. When another flow owns
the preceding part of the scenario, connect the two with `ref` rather than
copying the earlier steps.

## Declaring a flow

Every flow lives in its own `.ai` source and begins with a project-wide
identifier:

```insight
flow save_source
    name = Save an Insight source
    description = Persists the active editor source
```

Use `name` for the short human-readable title and `description` for the outcome
or purpose of the scenario. Code locations belong to individual interactions,
where they explain which implementation performs a particular step.

A flow source is ordered as follows:

1. the `flow` header;
2. one contiguous block of imports;
3. optional local participants and deployment bindings;
4. the interaction body.

Imports, local participants, and bindings must be declared before the first
interaction, group, loop, condition, or reference.

## Importing participants

Flows normally use elements that already exist in the logical model:

```insight
import customer from context commerce
import storefront from context commerce
import checkout_api from context commerce
import payment_provider from context external_platforms
```

Imports form one block near the beginning of the file. The imported elements
retain their original architectural identity; the flow only gives them a role
in this scenario.

A flow may mix C1, C2, and C3 participants. One system may be represented by a
component because that detail is modeled, while an external dependency appears
only as a system. Use the most specific level supported by the model and the
available evidence. Do not invent missing components merely to make every
participant use the same depth.

## Writing interactions

Flow interactions use Insight's typed relationship operators:

| Source | Data direction | Typical meaning |
| --- | --- | --- |
| `a -> b` | `a` to `b` | synchronous call |
| `a <- b` | `b` to `a` | synchronous return |
| `a ~> b` | `a` to `b` | asynchronous message |
| `a <~ b` | `b` to `a` | asynchronous message in the reverse direction |

The order of the participants identifies the dependency. The arrow shows the
direction of the interaction. If a subscriber declares `mailer ~> order_api`
with `via = order_created`, write the publisher's event as
`mailer <~ order_api` with the same `via`. The sequence shows the event
traveling from `order_api` to `mailer` along the subscriber's dependency.

A reverse synchronous interaction is displayed as a dashed return message in
the sequence diagram:

```insight
api -> repository
    description = Loads the project

api <- repository
    description = Returns the project
```

Writing `repository -> api` means a new call initiated by the repository. It
is not the same as returning data from the earlier call.

Follow the real data direction rather than forcing every request into a
symmetrical request-response pair. For example, an HTTP command may produce an
event instead of returning the business result directly:

```insight
frontend -> export_api
    description = Starts the export

export_api ~> export_events
    description = Publishes the completed export
```

### Linking a step to code

An interaction can record where its implementation was found:

```insight
workspace_page -> api
    technology = HTTP
    codeSource = src/project-session-controller.ts
    codeSymbol = getProject
    codeCommit = 62b4d15
    description = GET /api/projects/{id}
```

`codeSource` names the source file, `codeSymbol` names the relevant symbol, and
`codeCommit` records the revision when provenance must be reproducible. These
attributes usually belong to the forward call. The reply normally needs only a
description of the returned result. Set `technology` to the protocol for
a remote call or message. The sequence diagram combines it with `codeSymbol`
to show a title such as `HTTP getProject` or `gRPC GetProject`. A local call
with only `codeSymbol` shows the method name. The source path appears below
the title in brackets, followed by the description.

## Groups and loops

A group names a meaningful part of a larger scenario:

```insight
group = Persist project sources
    api -> repository
        description = Saves the project

    api <- repository
        description = Returns the updated project
```

Do not add a group when its boundary would be identical to the surrounding
flow or condition branch. The label should help a reader understand a genuine
substage.

A loop describes repeated execution without copying the same interactions:

```insight
loop = For each project source
    parser -> linker
        description = Adds the parsed source
```

Groups, loops, conditions, and references can be nested to match the real
scenario.

## Conditions

Use `condition` when the scenario has alternative paths:

```insight
condition
    if = Session is authenticated
        workspace_page -> api
            description = Loads the project

    elseIf = Session can be refreshed
        ref refresh_session

    else
        ref oidc_login
```

A condition begins with `if`, may contain several `elseIf` branches, and may
finish with one `else`. The labels explain the alternatives to the reader;
Archinsight preserves the structure but does not execute the expressions.

## Reusing another flow

Use `ref` to connect a separately modeled subprocess or a sequence reused in
several scenarios. For a cross-service call, keep the interaction in the parent
flow so the reader can see who calls whom, how, and why. A reference can appear
at the entry or exit of a flow or inside any branch, including nested branches.
Use its position to show when the transition takes place.

```insight
condition
    if = Browser rendering fails
        preview -> renderer
            technology = HTTP
            codeSymbol = renderSvg
            description = Requests a server render after the browser failure

        ref render_fallback
```

The target flow must exist and declare a reciprocal reference. For a one-way
handoff, the receiving flow can put that reference at its entry to identify the
triggering flow. The example below places the reciprocal reference at a return
point because the server sends a reply.

```insight
flow render_fallback
    name = Render on the server

import renderer from context archinsight
import preview from context archinsight

preview <- renderer
    description = Returns the server-rendered diagram

ref link_and_render
```

Archinsight does not infer a continuation from navigation information such as
`referenced by`. If a flow can continue to several other flows from different
branches, write each `ref` in the corresponding branch.

A reference is displayed as a frame and is not expanded recursively. Cycles
and self-references therefore remain readable. **Go to declaration** on the
frame opens the referenced flow source and its sequence diagram.

## Flow-local participants

Declare a named C1-C3 participant inside a standalone scenario or a bootstrap
draft.

```insight
actor visitor
    name = Anonymous visitor
```

The participant exists only in that file and appears in the standalone flow
diagram. Interactions connected to it cannot be projected onto C or deployment
diagrams because those diagrams have no corresponding model element.

Prefer an imported participant when the element is already modeled. Use a
flow-local participant when its standalone-only scope is intentional.

## Including deployment infrastructure

A scenario may need to show that a component reads a database, publishes to a
broker, or uses another infrastructure resource. Expose an imported logical
owner's effective deployment use with `bind`. The use can come from an owner's
`uses`, a deployment profile, or `shares`.

```insight
flow save_source
    name = Save an Insight source

import backend from context archinsight
import repository_mapper from context archinsight

bind storage from backend as project_database

repository_mapper -> project_database
    description = Persists the source

repository_mapper <- project_database
    description = Confirms the write
```

Here `storage` is the effective deployment-use name on `backend`, and
`project_database` is the local name used by the flow. When the deployment-use
name is already suitable, omit the alias:

```insight
bind project_database from backend
```

The owner after `from` must be an imported logical element. The bound resource
appears in the standalone sequence and can follow its existing environment
realizations on deployment diagrams. A missing effective use produces
`FLOW_BINDING_MISSING`.

If a project does not use Deployment and models a database, cache, or broker as
an ordinary C2 container, import that container like any other participant.

## How flows relate to logical relationships

Flows use the logical model; they do not add relationships to it. An authored
`links:` block states that an architectural dependency exists. A flow states
that a particular scenario uses it at a particular moment.

When an interaction corresponds to an existing wire, Archinsight can list the
flow from that arrow and play the interaction on the current diagram. Many
flows may use the same architectural relationship. The linker associates a
step with the closest compatible wires using the declared participant order,
operator, and any supplied `call` or `via`. A `matched` step records this
association. Review technology, descriptions, and annotations against the
evidence when checking conformance.

If a step between imported logical participants has no compatible wire, it
still appears in the standalone flow diagram and Archinsight reports
`FLOW_WIRE_MISSING`. Review the evidence and the intended wire before
classifying the finding as drift.

## Viewing a flow

Opening a flow source shows its sequence diagram alongside the source. The
diagram keeps the participants, order, directions, groups, loops, conditions,
and references written in the file. It has no C1/C2/C3 selector because it
shows the scenario as authored.

On a logical diagram, select an arrow to open the searchable list of flows
that use that relationship. Starting a flow highlights its participating
relationships and plays the visible steps in order.

On a deployment diagram, one logical interaction may follow several physical
hops. Environment-specific realizations of the same interaction can play in
parallel. Selecting an infrastructure element can also show the flows that are
structurally exposed to it. Exposure means that the resource participates in
the scenario; it does not by itself predict the exact failure outcome.

## Authoring checklist

Before considering a flow complete, check that:

- it begins at a real user, API, scheduler, event, or referenced-flow entry;
- it reaches the result visible to that caller or actor;
- its participants and operators exist in the linked model;
- all imports form one block and every other participant is declared;
- calls, replies, and messages follow the real data direction;
- code provenance is attached to the interaction that performs the work;
- groups describe meaningful substages;
- repeated coherent sequences are extracted and reused with `ref`;
- flow-local participants are intentional;
- infrastructure is included through a valid deployment `bind` rather than
  guessed from a class or component name;
- reported drift is investigated instead of hidden with an invented link;
- `archinsight link` completes without flow reference, binding, participant,
  or structural errors.
