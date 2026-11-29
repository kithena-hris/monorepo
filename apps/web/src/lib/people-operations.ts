/**
 * Every GraphQL operation the tenant app sends People, through the router
 * (PEO-113).
 *
 * A fixed list, and the only one: the router runs a persisted-operation
 * safelist in production, and `apps/gateway/persisted/` is generated from this
 * file (`pnpm --filter @kithena/gateway persist`), so an operation that is not
 * here is refused before People sees it. The browser never chooses one — the
 * server actions and the page loader name them.
 *
 * Plain text, no `server-only`: the generator reads it too.
 */

const RECORD_FIELD = `
  fragment RecordFieldParts on RecordField {
    key label description dataType options { value label } required missing readOnly currency openEnded ownedBy keptIn sensitive askable
  }`;

const ENTRY = `
  fragment EntryParts on FormEntry {
    __typename
    ... on TextEntry { key text }
    ... on FlagEntry { key flag }
    ... on ListEntry { key items }
    ... on MoneyEntry { key amountMinor currency }
    ... on SealedEntry { key last4 }
    ... on EmptyEntry { key }
  }`;

const STAGE = `
  fragment StageParts on ImportStage {
    __typename
    ... on ImportMapStage {
      step file { name rows sheet }
      columns { index header status key source confidence reason adds }
      fields { key label sensitive }
    }
    ... on ImportReviewStage {
      step file { name rows sheet }
      dryRun {
        counts { create update unchanged blocked duplicate }
        incomplete { count byField { label count } }
        ignoredColumns
        sheets { sheet key imported }
        corrections { row from to }
        blocked { row person problem cell }
        findings { row cell label level message }
        sensitive { fields values }
      }
      blockedUrl
    }
    ... on ImportDoneStage {
      step file { name rows sheet } created updated blocked reportUrl forReview held appliedWithoutApproval
    }
  }`;

/** A person's doubted identifiers still open (PEO-125). Never the value. */
const REVIEW = `
  fragment ReviewParts on IdentifierReviewEntry {
    key label state findings { level code message } note
  }`;

/** A value waiting for HR's approval (PEO-077), masked as its field is. */
const PENDING = `
  fragment PendingParts on PendingField {
    id key label kind value { ...EntryParts } effectiveFrom requestedAt expiresAt requestedBy reason
    mine canDecide canSelfApprove awaitingReview findings { level code message }
  }`;

/** A change in the approvals inbox (PEO-077), waiting or decided, masked as its field is. */
const APPROVAL = `
  fragment ApprovalParts on ApprovalItem {
    id personId name avatarUrl key label kind readable effectiveFrom requestedAt expiresAt requestedBy
    reason mine canDecide canSelfApprove awaitingReview findings { level code message }
    flags { code title detail }
    comparisons { label percent highlight }
    flagNote flagSummary canAsk canMark state decidedBy decidedAt note
    questions { id question askedBy askedAt answer answeredAt canAnswer }
    value { ...EntryParts }
    current { ...EntryParts }
  }`;

/** What the country checks warned about, on a save or before one (PEO-125). */
const FINDINGS = 'findings { key label level code message review }';

/** The same, per grid cell: which person each is about. */
const GRID_FINDINGS = 'findings { personId key label level code message review }';

export const OPERATIONS = {
  /* ------------------------------------------------------------- reads -- */
  Onboarding: `query Onboarding {
    peopleOnboarding {
      firstName
      sections { key label visibility ask fields { ...RecordFieldParts } }
      values { ...EntryParts }
      saved
      reviews { ...ReviewParts }
    }
  }${RECORD_FIELD}${ENTRY}${REVIEW}`,

  Profile: `query Profile($personId: ID) {
    peopleProfile(personId: $personId) {
      person { name summary avatarUrl missing canChangePhoto canViewAs }
      sections { key label visibility readsLogged fields { ...RecordFieldParts } }
      values { ...EntryParts }
      calendar { today timeZone now }
      employment {
        status
        periods {
          period startedOn lastWorkingDay leavingReason eligibleForRehire noticeFrom rehireOverrideReason
        }
      }
      placement {
        legalEntityId locationId
        entities { value label }
        locations { value label legalEntityId }
      }
      reviews { ...ReviewParts }
      pending { ...PendingParts }
      requests { key label requestedAt by }
      files { id name mediaType size }
      reportingLine {
        chain { id name title avatarUrl }
        peers { id name title avatarUrl }
        morePeers
      }
    }
  }${RECORD_FIELD}${ENTRY}${REVIEW}${PENDING}`,

  /** A record as of a date, and every change behind it (PEO-064). */
  History: `query History($personId: ID, $asOf: String) {
    peopleHistory(personId: $personId, asOf: $asOf) {
      person { id name }
      asOf
      sections { key label visibility fields { ...RecordFieldParts } }
      dated
      values { ...EntryParts }
      changes {
        id key effectiveFrom recordedAt by supersedes supersededBy
        actor { kind avatarUrl }
        value { ...EntryParts }
      }
    }
  }${RECORD_FIELD}${ENTRY}`,

  /**
   * Changes waiting for approval (PEO-077): every one for HR, the viewer's own
   * otherwise. For HR, also why each is flagged, what was decided lately and
   * what Kithena checks (design AI7, AI8).
   */
  Approvals: `query Approvals($decidedAfter: String, $after: String, $change: ID, $flagged: Boolean) {
    peopleApprovals(decidedAfter: $decidedAfter, after: $after, change: $change, flagged: $flagged) {
      isHr canTune
      items { ...ApprovalParts }
      itemsNext
      decided { ...ApprovalParts }
      decidedNext
      decidedTotal
      checks { code title detail on }
      last90 { flagged rejected marked }
    }
  }${APPROVAL}${ENTRY}`,

  /** The viewer's own requests, decided (E10): an employee's Decided tab, theirs alone. */
  OwnDecided: `query OwnDecided {
    peopleOwnDecided {
      changes { ...ApprovalParts before { ...EntryParts } }
      identifiers { personId name label outcome decidedBy decidedAt note }
    }
  }${APPROVAL}${ENTRY}`,

  IdentifierReviews: `query IdentifierReviews($after: String, $person: ID) {
    peopleIdentifierReviews(after: $after, person: $person) {
      items { personId name avatarUrl attributeKey label last4 findings { level code message } enteredAt held enteredBy }
      next
      decided { personId name label outcome decidedBy decidedAt note }
    }
  }`,

  Duplicates: `query Duplicates($a: ID, $b: ID, $mergesAfter: String, $after: String) {
    peopleDuplicates(a: $a, b: $b, mergesAfter: $mergesAfter, after: $after) {
      items { personIds names reasons match flaggedBy avatarUrls }
      next
      merges { absorbedId survivorId absorbedName survivorName mergedAt reversed kept account refusal }
      mergesNext
      comparison {
        people { id name status refusal }
        rows { key label values same takeable }
      }
    }
  }`,

  GridCheck: `query GridCheck($changes: [GridChangeInput!]!) {
    peopleGridCheck(changes: $changes) { ${GRID_FINDINGS} }
  }`,

  /** The people chosen for a bulk edit, and what HR may set on them (PEO-071). */
  BulkEdit: `query BulkEdit($personIds: [ID!]!) {
    peopleBulkEdit(personIds: $personIds) {
      people { id name }
      sections { key label visibility fields { ...RecordFieldParts } }
      today limit
      placement { entities { value label } locations { value label legalEntityId } }
    }
  }${RECORD_FIELD}`,

  /** What a page of a bulk edit would change and refuse; nothing is kept. */
  BulkEditPreview: `query BulkEditPreview(
    $personIds: [ID!]!, $values: [FormValueInput!]!, $effectiveFrom: String!, $applySensitiveWithoutApproval: Boolean
  ) {
    peopleBulkEditPreview(
      personIds: $personIds, values: $values, effectiveFrom: $effectiveFrom,
      applySensitiveWithoutApproval: $applySensitiveWithoutApproval
    ) {
      committed rows { personId name outcome held changes { key label dated before { ...EntryParts } after { ...EntryParts } } refusal { code message keys } ${FINDINGS} }
    }
  }${ENTRY}`,

  /** Who a page of a bulk hire would hire and skip, and why; nothing is kept. */
  BulkHirePreview: `query BulkHirePreview($hires: [BulkHireInput!]!) {
    peopleBulkHirePreview(hires: $hires) {
      committed rows { personId name outcome held changes { key label dated before { ...EntryParts } after { ...EntryParts } } refusal { code message keys } ${FINDINGS} }
    }
  }${ENTRY}`,

  IdentifierCheck: `query IdentifierCheck($personId: ID, $changed: [FormValueInput!]!) {
    peopleIdentifierCheck(personId: $personId, changed: $changed) { ${FINDINGS} }
  }`,

  FullValues: `query FullValues($before: ID, $request: ID) {
    peopleFullValues(before: $before, request: $request) {
      canRequest canDecide
      fields { key label }
      requests { id state mine requestedBy reason fields people requestedAt expiresAt note link }
      next
    }
  }`,

  WebhookDeliveries: `query WebhookDeliveries($endpointId: ID!, $after: ID) {
    peopleWebhookDeliveries(endpointId: $endpointId, after: $after) {
      endpoint { id url enabled }
      deliveries { id eventName status attempts lastResponse createdAt deliveredAt replayOf }
      next
      total
    }
  }`,

  /** The viewer's roles: which of People's sections the shell draws, beside every screen. */
  Home: `query Home {
    peopleHome { hr admin finance }
  }`,

  /** How many decisions wait for this viewer, counted: the shell's bell and badges. */
  Waiting: `query Waiting {
    peopleWaiting {
      identifiers duplicates accessRequests flagged asked exports changes
      identifiersBy duplicatesBy accessRequestsBy exportsBy
    }
  }`,

  /** Where People starts: the viewer, their line, and what waits for them. */
  Overview: `query Overview {
    peopleOverview {
      roles { hr admin finance }
      now
      me {
        id name avatarUrl title department email phone location timeZone startedOn today
        status missing required
      }
      reportingLine {
        managers { id name title avatarUrl }
        moreAbove peers
        reports { id name title avatarUrl }
        reportsTotal reportsFilter
      }
      approvals { isHr total flagged flagReason items { id personId name avatarUrl label requestedAt requestedBy asked } }
      missing { key label sectionKey section ownedBy }
      corrections { key label sectionKey reason }
      team { waiting toFill }
      setup { photo fields { key sectionKey label description dataType required } }
      viewedAs { id by at endedAt specialCategory }
      imports { id status finishedAt people fields fileName }
    }
  }`,

  /** A person's photo, to somebody who may read them: the tenant app's photo route. */
  Photo: `query Photo($personId: ID!) {
    peoplePhoto(personId: $personId) { mediaType data checksum }
  }`,

  /**
   * The central activity log (`platform/audit`, `docs/audit.md`): not People's,
   * but reached the same way, through the router, and listed here because this
   * is the tenant app's one list of operations.
   */
  Activity: `query Activity($module: String, $areas: [String!], $by: String, $actor: ID, $subject: ID, $from: String, $to: String, $zone: String, $search: String, $before: ID) {
    auditActivity(module: $module, areas: $areas, by: $by, actor: $actor, subject: $subject, from: $from, to: $to, zone: $zone, search: $search, before: $before) {
      entries {
        id occurredAt module area action detail actorKind actorAccountId onBehalfOf operatorLabel
        subjectKind subjectId subjectLabel reason outcome via ai supportSignIn { entryId at reason }
      }
      next
      total
    }
  }`,

  /** Names and faces for the activity log's ids, as the viewer may read them. */
  Names: `query Names($accountIds: [ID!], $personIds: [ID!]) {
    peopleNames(accountIds: $accountIds, personIds: $personIds) {
      people { accountId personId name avatarUrl }
    }
  }`,

  /** A field's file, to somebody who may read that field: the tenant app's file route. */
  File: `query File($id: ID!) {
    peopleFile(id: $id) { name mediaType data }
  }`,

  Organisation: `query Organisation {
    peopleOrganisation {
      canManage
      settings { defaultTimeZone cohortMinimum photoAtSignup slug displayName inboxRules }
      legalEntities { id name country timeZone archived }
      locations { id legalEntityId name country timeZone zones { effectiveFrom timeZone } archived }
      orgUnits { id name parentId path archived }
      numberings { legalEntityId prefix digits nextValue }
      countries { code name }
      timeZones
      retentionFloors { floor months status reviewedBy reviewedOn }
      upcomingErasures { personId name dueOn floors waitingForReview }
      payBands { id grade currency minimumMinor midpointMinor maximumMinor effectiveFrom recordedAt supersedes }
    }
  }`,

  Directory: `query Directory($search: String, $filter: String, $after: ID, $segment: ID, $incomplete: Boolean, $conditions: [DirectoryConditionInput!], $match: String, $sort: String, $top: Int) {
    peopleDirectory(search: $search, filter: $filter, after: $after, segment: $segment, incomplete: $incomplete, conditions: $conditions, match: $match, sort: $sort, top: $top) {
      total active notStarted leaving incomplete
      views { everyone starting leaving incomplete }
      segment { id name }
      segments { id name }
      columns { key label shown sortable }
      fields { key label kind options { value label } }
      metrics { key label kind filter most least }
      query { conditions { key op values } match sort { key direction } top }
      filterable { key label options { value label } }
      now
      people { id name email avatarUrl timeZone values { key value } people { key id name avatarUrl } missing }
      next
      can { import export bulkEdit }
      suggestions remind
    }
  }`,

  /** The directory as a tree: everybody this viewer may list, with their manager, in one read. */
  OrgChart: `query OrgChart {
    peopleOrgChart {
      people { id name title managerId managerName avatarUrl status team location startsOn }
      truncated
    }
  }`,

  Completeness: `query Completeness($after: ID, $person: ID) {
    peopleCompleteness(after: $after, person: $person) {
      since
      waiting { people lastReminded due }
      completedThisWeek
      toFill
      listed
      hrListed
      blocking
      fields { key label dataType currency options { value label } person sensitive }
      rows { personId name department manager missing owner remindedAt }
      next
    }
  }`,

  /* "Remind N people" (V4): the weekly sweep, now; nobody gets two in a week. */
  RemindWaiting: `mutation RemindWaiting($key: String!) {
    remindWaiting(idempotencyKey: $key) { sent failed skipped }
  }`,

  /* The phone's People tab search (MV1): how many people, and nothing else. */
  Headcount: `query Headcount { peopleHeadcount }`,

  PeoplePicker: `query PeoplePicker($search: String, $after: ID) {
    peoplePicker(search: $search, after: $after) {
      options { value label description }
      next
    }
  }`,

  RoleSettings: `query RoleSettings($search: String, $after: ID) {
    peopleRoleSettings(search: $search, after: $after) {
      viewerAccountId canManage
      people { accountId personId name workEmail roles }
      next
      total
      holders { accountId personId name workEmail roles }
    }
  }`,

  Registry: `query Registry {
    peopleRegistry {
      published { version publishedAt }
      unpublishedChanges
      sections { key label visibility ownership origin fixed }
      fields {
        key sectionKey label description dataType options requiredness ownership visibility
        collectAt classification piiKind requiresApproval signup signupAskable aiEligible aiShareable encrypted encryptable origin pending
        review decimals currency openEnded
        requiredWhen { ...PredicateParts }
        visibilityRules { scopes when { ...PredicateParts } }
      }
      choices {
        legalEntities { value label }
        countries { value label }
        employmentTypes { value label }
        workModels { value label }
      }
    }
  }
  fragment PredicateParts on PersonPredicate {
    combine
    clauses { operand in key is equals }
  }`,

  Setup: `query Setup {
    peopleSetup {
      legalEntity { name country }
      entityConfirmed
      countries { code name }
      packs {
        country countryName fields
        sections { key label summary required requiredByLaw onByDefault }
      }
      published
      profile {
        sections { key label visibility fields { ...RecordFieldParts } }
        values { ...EntryParts }
        pending { ...PendingParts }
      }
    }
  }${RECORD_FIELD}${ENTRY}${PENDING}`,

  Integrations: `query Integrations {
    peopleIntegrations {
      schemaVersion deliveries24h events
      fields { key label refused }
      endpoints {
        id url enabled events allowlist alertEmail retrying problem lastDelivery secretRotated
      }
      scim {
        url paths extension
        mappable { key label }
        connections { id system createdAt tokenRotatedAt revokedAt linked mapping { path key } }
      }
    }
  }`,

  ExportBuilder: `query ExportBuilder($conditions: [DirectoryConditionInput!], $match: String) {
    peopleExportBuilder(conditions: $conditions, match: $match) {
      today
      who { value label count }
      sections { key label fields { key label } }
    }
  }`,

  /* A scheduled report's file, from the link in its email (PEO-069): the requester's own only. */
  ScheduledExport: `query ScheduledExport($id: ID!) {
    peopleExport(id: $id) { id status expiresAt links { name url } }
  }`,

  /** Import & export's one history (V6): both ledgers, newest first; HR and People admins. */
  TransferHistory: `query TransferHistory($before: ID) {
    peopleTransferHistory(before: $before) {
      items {
        id kind title at downloadable reportUrl
        by { name avatarUrl }
        imported { created updated blocked }
        exported { rows format }
        run { status label people { done total } }
      }
      next
      total
    }
  }`,

  /** The import template: a header row as CSV text, for the shell's download route. */
  ImportTemplate: `query ImportTemplate {
    peopleImportTemplate
  }`,

  /** One Insights tab as CSV text, for the shell's download route. */
  AnalyticsExport: `query AnalyticsExport($tab: String!, $segment: ID) {
    peopleAnalyticsExport(tab: $tab, segment: $segment)
  }`,

  Analytics: `query Analytics($segment: ID) {
    peopleAnalytics(segment: $segment) {
      asOf source sourceNote minimum
      segment { id name }
      segments { id name }
      headcount { value change trend { label value } }
      startingSoon
      attrition { percent leavers formula trend { label value } }
      complete { percent incomplete change trend { label value } }
      expiringIn90Days
      expiries { today items { kind personId name day } }
      movement { period opening joiners moves leavers closing }
      completenessBySection { label value }
      tenure { label headcount leavers }
      span { label value }
      joiners { months departments cells { row column value } }
      composition { categories series { label values } }
      selfId { key label status minimum publishedAsOf total note cells { label value } }
      pay {
        asOf minimum
        grade { ...PayGroup }
        tenure { ...PayGroup }
        compa { ...PayGroup }
      }
    }
  }
  fragment PayGroup on AnalyticsPayGroup {
    label currency status people p25 median p75
    band { minimumMinor midpointMinor maximumMinor }
  }`,

  /*
   * What changed (design AI5, AI6, MA4, MA5): its own block. Each crosses as
   * JSON text, its shape People's Zod schema (`application/screens/what-changed.ts`).
   */
  WhatChanged: `query WhatChanged($period: String, $from: String, $to: String, $segment: ID) {
    peopleWhatChanged(period: $period, from: $from, to: $to, segment: $segment)
  }`,
  WhatChangedWorded: `query WhatChangedWorded($period: String, $from: String, $to: String, $segment: ID) {
    peopleWhatChangedWorded(period: $period, from: $from, to: $to, segment: $segment)
  }`,
  WhatChangedAsk: `query WhatChangedAsk($input: String!) {
    peopleWhatChangedAsk(input: $input)
  }`,
  SummaryDraft: `query SummaryDraft($input: String!) {
    peopleSummaryDraft(input: $input)
  }`,
  SummaryPdf: `query SummaryPdf($input: String!) {
    peopleSummaryPdf(input: $input)
  }`,
  SharedSummary: `query SharedSummary($id: ID!) {
    peopleSharedSummary(id: $id)
  }`,
  SharedSummaryPdf: `query SharedSummaryPdf($id: ID!) {
    peopleSharedSummaryPdf(id: $id)
  }`,
  ShareSummary: `mutation ShareSummary($input: String!, $key: String!) {
    peopleShareSummary(input: $input, idempotencyKey: $key)
  }`,

  /** A field's new type, every value it holds read again as that type (JSON); nothing written. */
  FieldChange: `query FieldChange($field: String!, $to: String) {
    peopleFieldChange(key: $field, to: $to)
  }`,

  PublishPreview: `query PublishPreview($requiredFrom: String!) {
    peoplePublishPreview(requiredFrom: $requiredFrom) {
      nextVersion unchanged
      changes { kind key summary specialCategory }
      impact { evaluated becomingIncomplete becomingComplete forEmployees forStaff }
      integrationsNotified
    }
  }`,

  ClassificationAdvice: `query ClassificationAdvice(
    $label: String!, $description: String, $dataType: String!, $sectionKey: String!, $options: [String!]!
  ) {
    peopleClassificationAdvice(
      label: $label, description: $description, dataType: $dataType, sectionKey: $sectionKey, options: $options
    ) { kind classification piiKind reason floor }
  }`,

  /* ------------------------------------------------------------ writes -- */
  SaveOwnSection: `mutation SaveOwnSection($changed: [FormValueInput!]!, $key: String!) {
    saveOwnSection(changed: $changed, idempotencyKey: $key) { ok held ${FINDINGS} }
  }`,

  SavePersonSection: `mutation SavePersonSection($personId: ID!, $changed: [FormValueInput!]!, $key: String!) {
    savePersonSection(personId: $personId, changed: $changed, idempotencyKey: $key) { ok held ${FINDINGS} }
  }`,

  ReviewIdentifier: `mutation ReviewIdentifier(
    $personId: ID!, $attributeKey: String!, $decision: IdentifierReviewDecision!, $note: String, $key: String!
  ) {
    reviewIdentifier(
      personId: $personId, attributeKey: $attributeKey, decision: $decision, note: $note, idempotencyKey: $key
    ) { reviewId state }
  }`,

  RevealIdentifier: `mutation RevealIdentifier($personId: ID!, $attributeKey: String!) {
    revealIdentifier(personId: $personId, attributeKey: $attributeKey) { attributeKey value }
  }`,

  PlacePerson: `mutation PlacePerson($personId: ID!, $legalEntityId: ID, $locationId: ID, $effectiveFrom: String, $key: String!) {
    placePerson(personId: $personId, legalEntityId: $legalEntityId, locationId: $locationId, effectiveFrom: $effectiveFrom, idempotencyKey: $key) { id }
  }`,

  BulkEditPeople: `mutation BulkEditPeople(
    $personIds: [ID!]!, $values: [FormValueInput!]!, $effectiveFrom: String!, $applySensitiveWithoutApproval: Boolean,
    $key: String!
  ) {
    bulkEditPeople(
      personIds: $personIds, values: $values, effectiveFrom: $effectiveFrom,
      applySensitiveWithoutApproval: $applySensitiveWithoutApproval, idempotencyKey: $key
    ) {
      committed rows { personId name outcome held changes { key label dated before { ...EntryParts } after { ...EntryParts } } refusal { code message keys } ${FINDINGS} }
    }
  }${ENTRY}`,

  /** A page of a bulk hire: provisional people, each from a start date. */
  BulkHirePeople: `mutation BulkHirePeople($hires: [BulkHireInput!]!, $key: String!) {
    bulkHirePeople(hires: $hires, idempotencyKey: $key) {
      committed rows { personId name outcome held changes { key label dated before { ...EntryParts } after { ...EntryParts } } refusal { code message keys } ${FINDINGS} }
    }
  }${ENTRY}`,

  SaveCompletenessGrid: `mutation SaveCompletenessGrid($changes: [GridChangeInput!]!, $key: String!) {
    saveCompletenessGrid(changes: $changes, idempotencyKey: $key) { ok held ${GRID_FINDINGS} }
  }`,

  ConfirmSetupEntity: `mutation ConfirmSetupEntity($name: String!, $country: String!, $key: String!) {
    confirmSetupEntity(name: $name, country: $country, idempotencyKey: $key) { ok }
  }`,

  PublishSetup: `mutation PublishSetup($country: String!, $sections: [String!]!, $key: String!) {
    publishSetup(country: $country, sections: $sections, idempotencyKey: $key) { version }
  }`,

  AddDraftSection: `mutation AddDraftSection($label: String!, $key: String!) {
    addDraftSection(label: $label, idempotencyKey: $key) { ok }
  }`,

  ReorderDraftSections: `mutation ReorderDraftSections($order: [String!]!, $key: String!) {
    reorderDraftSections(order: $order, idempotencyKey: $key) { ok }
  }`,

  ReorderDraftFields: `mutation ReorderDraftFields($sectionKey: String!, $order: [String!]!, $key: String!) {
    reorderDraftFields(sectionKey: $sectionKey, order: $order, idempotencyKey: $key) { ok }
  }`,

  Ask: `query Ask($question: String!, $earlier: [String!]) {
    peopleAsk(question: $question, earlier: $earlier) { text understood answered people { id name title } }
  }`,

  Chat: `query Chat {
    peopleChat {
      apps { key name canConnect connection { workspace connectedAt } }
      notices { key label description to action on }
      fields { on { key label } shareable }
    }
  }`,

  ConnectChatApp: `mutation ConnectChatApp($app: String!, $origin: String!) {
    connectChatApp(app: $app, origin: $origin)
  }`,

  CompleteChatApp: `mutation CompleteChatApp($app: String!, $code: String!, $state: String!, $key: String!) {
    completeChatApp(app: $app, code: $code, state: $state, idempotencyKey: $key) { apps { key } }
  }`,

  DisconnectChatApp: `mutation DisconnectChatApp($app: String!, $key: String!) {
    disconnectChatApp(app: $app, idempotencyKey: $key) { apps { key } }
  }`,

  SetChatNotice: `mutation SetChatNotice($notice: String!, $on: Boolean!, $key: String!) {
    setChatNotice(key: $notice, on: $on, idempotencyKey: $key) { notices { key on } }
  }`,

  SetFieldAssistant: `mutation SetFieldAssistant($field: String!, $share: Boolean!, $key: String!) {
    setFieldAssistant(key: $field, share: $share, idempotencyKey: $key) { ok }
  }`,

  SetFieldSignup: `mutation SetFieldSignup($field: String!, $ask: String!, $key: String!) {
    setFieldSignup(key: $field, ask: $ask, idempotencyKey: $key) { ok }
  }`,

  SaveDraftField: `mutation SaveDraftField($input: DraftFieldInput!, $editing: String, $key: String!) {
    saveDraftField(input: $input, editing: $editing, idempotencyKey: $key) { ok }
  }`,

  /** Publish a field's new type with what HR decided for each value (JSON in and out). */
  ApplyFieldChange: `mutation ApplyFieldChange($field: String!, $input: String!, $key: String!) {
    applyFieldChange(key: $field, input: $input, idempotencyKey: $key)
  }`,

  PublishDraft: `mutation PublishDraft($requiredFrom: String!, $key: String!) {
    publishDraft(requiredFrom: $requiredFrom, idempotencyKey: $key) { version }
  }`,

  CreateWebhookEndpoint: `mutation CreateWebhookEndpoint(
    $url: String!, $events: [String!]!, $allowlist: [String!]!, $alertEmail: String!, $key: String!
  ) {
    createWebhookEndpoint(
      url: $url, events: $events, allowlist: $allowlist, alertEmail: $alertEmail, idempotencyKey: $key
    ) { id secret }
  }`,

  UpdateWebhookEndpoint: `mutation UpdateWebhookEndpoint(
    $id: ID!, $url: String, $events: [String!], $allowlist: [String!], $alertEmail: String,
    $enabled: Boolean, $key: String!
  ) {
    updateWebhookEndpoint(
      id: $id, url: $url, events: $events, allowlist: $allowlist, alertEmail: $alertEmail,
      enabled: $enabled, idempotencyKey: $key
    ) { ok }
  }`,

  RotateWebhookSecret: `mutation RotateWebhookSecret($id: ID!, $key: String!) {
    rotateWebhookSecret(id: $id, idempotencyKey: $key) { id secret }
  }`,

  CreateScimConnection: `mutation CreateScimConnection($system: String!, $key: String!) {
    createScimConnection(system: $system, idempotencyKey: $key) { id token }
  }`,

  RotateScimToken: `mutation RotateScimToken($id: ID!, $key: String!) {
    rotateScimToken(id: $id, idempotencyKey: $key) { id token }
  }`,

  RevokeScimConnection: `mutation RevokeScimConnection($id: ID!, $key: String!) {
    revokeScimConnection(id: $id, idempotencyKey: $key) { ok }
  }`,

  SetScimMapping: `mutation SetScimMapping($id: ID!, $mapping: [ScimMappingInput!]!, $key: String!) {
    setScimMapping(id: $id, mapping: $mapping, idempotencyKey: $key) { ok }
  }`,

  ReplayWebhookDelivery: `mutation ReplayWebhookDelivery($deliveryId: ID!, $key: String!) {
    replayWebhookDelivery(deliveryId: $deliveryId, idempotencyKey: $key) { deliveryId }
  }`,

  RequestFullValues: `mutation RequestFullValues($fields: [String!]!, $reason: String!, $key: String!) {
    requestFullValues(fields: $fields, reason: $reason, idempotencyKey: $key) { id }
  }`,

  DecideFullValues: `mutation DecideFullValues($id: ID!, $approve: Boolean!, $note: String, $key: String!) {
    decideFullValues(id: $id, approve: $approve, note: $note, idempotencyKey: $key) { id }
  }`,

  GrantRole: `mutation GrantRole($accountId: ID!, $role: TenantRole!, $reason: String!, $key: String!) {
    grantRole(accountId: $accountId, role: $role, reason: $reason, idempotencyKey: $key) { accountId roles }
  }`,

  RevokeRole: `mutation RevokeRole($accountId: ID!, $role: TenantRole!, $reason: String!, $key: String!) {
    revokeRole(accountId: $accountId, role: $role, reason: $reason, idempotencyKey: $key) { accountId roles }
  }`,

  UpdatePeopleSettings: `mutation UpdatePeopleSettings($defaultTimeZone: String, $cohortMinimum: Int, $photoAtSignup: String, $inboxRules: String, $key: String!) {
    updatePeopleSettings(defaultTimeZone: $defaultTimeZone, cohortMinimum: $cohortMinimum, photoAtSignup: $photoAtSignup, inboxRules: $inboxRules, idempotencyKey: $key) {
      defaultTimeZone
    }
  }`,

  CreateLegalEntity: `mutation CreateLegalEntity($name: String!, $country: String!, $timeZone: String!, $key: String!) {
    createLegalEntity(name: $name, country: $country, timeZone: $timeZone, idempotencyKey: $key) { id }
  }`,

  UpdateLegalEntity: `mutation UpdateLegalEntity(
    $id: ID!, $name: String, $timeZone: String, $archived: Boolean, $key: String!
  ) {
    updateLegalEntity(id: $id, name: $name, timeZone: $timeZone, archived: $archived, idempotencyKey: $key) { id }
  }`,

  CreateLocation: `mutation CreateLocation(
    $legalEntityId: ID!, $name: String!, $country: String!, $timeZone: String!, $effectiveFrom: String, $key: String!
  ) {
    createLocation(
      legalEntityId: $legalEntityId, name: $name, country: $country, timeZone: $timeZone,
      effectiveFrom: $effectiveFrom, idempotencyKey: $key
    ) { id }
  }`,

  UpdateLocation: `mutation UpdateLocation($id: ID!, $name: String, $archived: Boolean, $key: String!) {
    updateLocation(id: $id, name: $name, archived: $archived, idempotencyKey: $key) { id }
  }`,

  ChangeLocationZone: `mutation ChangeLocationZone($id: ID!, $timeZone: String!, $effectiveFrom: String!, $key: String!) {
    changeLocationZone(id: $id, timeZone: $timeZone, effectiveFrom: $effectiveFrom, idempotencyKey: $key) { id }
  }`,

  CreateOrgUnit: `mutation CreateOrgUnit($name: String!, $parentId: ID, $key: String!) {
    createOrgUnit(name: $name, parentId: $parentId, idempotencyKey: $key) { id }
  }`,

  UpdateOrgUnit: `mutation UpdateOrgUnit($id: ID!, $name: String, $parentId: ID, $archived: Boolean, $key: String!) {
    updateOrgUnit(id: $id, name: $name, parentId: $parentId, archived: $archived, idempotencyKey: $key) { id }
  }`,

  SetEmployeeNumbering: `mutation SetEmployeeNumbering(
    $legalEntityId: ID!, $prefix: String!, $digits: Int!, $start: Float!, $key: String!
  ) {
    setEmployeeNumbering(
      legalEntityId: $legalEntityId, prefix: $prefix, digits: $digits, start: $start, idempotencyKey: $key
    ) { legalEntityId }
  }`,

  SetPayBand: `mutation SetPayBand(
    $grade: String!, $currency: String!, $minimumMinor: String!, $midpointMinor: String!,
    $maximumMinor: String!, $effectiveFrom: String!, $key: String!
  ) {
    setPayBand(
      grade: $grade, currency: $currency, minimumMinor: $minimumMinor, midpointMinor: $midpointMinor,
      maximumMinor: $maximumMinor, effectiveFrom: $effectiveFrom, idempotencyKey: $key
    ) { id }
  }`,

  GiveNotice: `mutation GiveNotice($personId: ID!, $lastWorkingDay: String!, $reason: LeavingReason, $key: String!) {
    giveNotice(personId: $personId, lastWorkingDay: $lastWorkingDay, reason: $reason, idempotencyKey: $key) { id }
  }`,

  WithdrawNotice: `mutation WithdrawNotice($personId: ID!, $key: String!) {
    withdrawNotice(personId: $personId, idempotencyKey: $key) { id }
  }`,

  TerminatePerson: `mutation TerminatePerson(
    $personId: ID!, $lastWorkingDay: String!, $reason: LeavingReason!, $note: String,
    $eligibleForRehire: Boolean, $endAccessNow: Boolean, $key: String!
  ) {
    terminatePerson(
      personId: $personId, lastWorkingDay: $lastWorkingDay, reason: $reason, note: $note,
      eligibleForRehire: $eligibleForRehire, endAccessNow: $endAccessNow, idempotencyKey: $key
    ) { id }
  }`,

  EndPersonAccess: `mutation EndPersonAccess($personId: ID!, $key: String!) {
    endPersonAccess(personId: $personId, idempotencyKey: $key) { id }
  }`,

  StartLeave: `mutation StartLeave($personId: ID!, $key: String!) {
    startLeave(personId: $personId, idempotencyKey: $key) { id }
  }`,

  EndLeave: `mutation EndLeave($personId: ID!, $key: String!) {
    endLeave(personId: $personId, idempotencyKey: $key) { id }
  }`,

  CreatePerson: `mutation CreatePerson($attributes: [AttributeValueInput!]!, $hireDate: String, $key: String!) {
    createPerson(attributes: $attributes, hireDate: $hireDate, idempotencyKey: $key) { id }
  }`,

  /** Where a hire stands with their account, by work email (the hire's card in Recruiting) */
  PersonInvitation: `query PersonInvitation($email: String!) {
    personInvitation(email: $email) { personId status state sendOn sentAt }
  }`,

  /** When the waiting hires' invitations go, from one sentence: a plan to confirm, nothing sent */
  InvitationPlan: `query InvitationPlan($instruction: String!, $personIds: [ID!]) {
    invitationPlan(instruction: $instruction, personIds: $personIds) {
      readBy
      rules { who withinDays when daysBefore date }
      hires { personId name startsOn missing send sendOn why }
    }
  }`,

  /** Invite a hire to the company now, or on sendOn */
  InvitePerson: `mutation InvitePerson($personId: ID!, $sendOn: String, $key: String!) {
    invitePerson(personId: $personId, sendOn: $sendOn, idempotencyKey: $key) { personId status state sendOn sentAt }
  }`,

  DiscardPerson: `mutation DiscardPerson($personId: ID!, $key: String!) {
    discardPerson(personId: $personId, idempotencyKey: $key) { id }
  }`,

  HirePerson: `mutation HirePerson($personId: ID!, $hireDate: String!, $legalEntityId: ID, $locationId: ID, $key: String!) {
    hirePerson(personId: $personId, hireDate: $hireDate, legalEntityId: $legalEntityId, locationId: $locationId, idempotencyKey: $key) { id }
  }`,

  RehirePerson: `mutation RehirePerson($personId: ID!, $startDate: String!, $overrideReason: String, $key: String!) {
    rehirePerson(personId: $personId, startDate: $startDate, overrideReason: $overrideReason, idempotencyKey: $key) { id }
  }`,

  MergePerson: `mutation MergePerson($personId: ID!, $absorbedPersonId: ID!, $take: [String!], $key: String!) {
    mergePerson(personId: $personId, absorbedPersonId: $absorbedPersonId, take: $take, idempotencyKey: $key) { id }
  }`,

  UnmergePerson: `mutation UnmergePerson($personId: ID!, $reason: String!, $key: String!) {
    unmergePerson(personId: $personId, reason: $reason, idempotencyKey: $key) { id }
  }`,

  DismissDuplicate: `mutation DismissDuplicate($personIds: [ID!]!, $key: String!) {
    dismissDuplicate(personIds: $personIds, idempotencyKey: $key) { decision }
  }`,

  StartImportUpload: `mutation StartImportUpload($name: String!, $size: Int!) {
    startImportUpload(name: $name, size: $size) { uploadId url method headers { name value } expiresAt }
  }`,

  StartPhotoUpload: `mutation StartPhotoUpload($personId: ID, $size: Int!) {
    startPhotoUpload(personId: $personId, size: $size) { uploadId url method headers { name value } expiresAt }
  }`,

  CompletePhotoUpload: `mutation CompletePhotoUpload($personId: ID, $uploadId: ID!, $key: String!) {
    completePhotoUpload(personId: $personId, uploadId: $uploadId, idempotencyKey: $key) { avatarUrl }
  }`,

  /**
   * A People administrator starts viewing the app as somebody: a handoff code
   * this app's server redeems at once (`lib/view-as.ts`). Never sent to a
   * browser.
   */
  StartViewingAs: `mutation StartViewingAs($personId: ID!, $reason: String!) {
    startViewingAs(personId: $personId, reason: $reason) { code expiresAt }
  }`,

  RequestDetails: `mutation RequestDetails($personId: ID!, $keys: [String!]!, $key: String!) {
    requestDetails(personId: $personId, keys: $keys, idempotencyKey: $key) { asked emailed }
  }`,

  StartFileUpload: `mutation StartFileUpload($personId: ID, $field: String!, $name: String!, $size: Int!) {
    startFileUpload(personId: $personId, key: $field, name: $name, size: $size) { uploadId url method headers { name value } expiresAt }
  }`,

  CompleteFileUpload: `mutation CompleteFileUpload($personId: ID, $field: String!, $uploadId: ID!, $key: String!) {
    completeFileUpload(personId: $personId, key: $field, uploadId: $uploadId, idempotencyKey: $key) { id name mediaType size }
  }`,

  RemovePhoto: `mutation RemovePhoto($personId: ID, $key: String!) {
    removePhoto(personId: $personId, idempotencyKey: $key) { avatarUrl }
  }`,

  CompleteImportUpload: `mutation CompleteImportUpload($uploadId: ID!) {
    completeImportUpload(uploadId: $uploadId) { ...StageParts }
  }${STAGE}`,

  DecidePendingChange: `mutation DecidePendingChange(
    $id: ID!, $approve: Boolean!, $note: String, $soleApprover: Boolean, $key: String!
  ) {
    decidePendingChange(
      id: $id, approve: $approve, note: $note, soleApprover: $soleApprover, idempotencyKey: $key
    ) { ok }
  }`,

  WithdrawPendingChange: `mutation WithdrawPendingChange($id: ID!, $key: String!) {
    withdrawPendingChange(id: $id, idempotencyKey: $key) { ok }
  }`,

  /* Flagged approvals (design AI7, AI8). */
  MarkPendingChangeNotUnusual: `mutation MarkPendingChangeNotUnusual($id: ID!, $key: String!) {
    markPendingChangeNotUnusual(id: $id, idempotencyKey: $key) { ok }
  }`,

  AskAboutPendingChange: `mutation AskAboutPendingChange($id: ID!, $question: String!, $key: String!) {
    askAboutPendingChange(id: $id, question: $question, idempotencyKey: $key) { ok }
  }`,

  AnswerApprovalQuestion: `mutation AnswerApprovalQuestion($id: ID!, $answer: String!, $key: String!) {
    answerApprovalQuestion(id: $id, answer: $answer, idempotencyKey: $key) { ok }
  }`,

  SetApprovalCheck: `mutation SetApprovalCheck($code: String!, $on: Boolean!, $key: String!) {
    setApprovalCheck(code: $code, on: $on, idempotencyKey: $key) { ok }
  }`,

  RequestExport: `mutation RequestExport(
    $format: String!, $fields: [String!], $asOf: String, $segmentId: ID, $recordOf: ID, $reason: String,
    $includePhotos: Boolean, $conditions: [DirectoryConditionInput!], $match: String, $filter: String,
    $key: String!
  ) {
    requestExport(
      format: $format, fields: $fields, asOf: $asOf, segmentId: $segmentId, recordOf: $recordOf, reason: $reason,
      includePhotos: $includePhotos, conditions: $conditions, match: $match, filter: $filter,
      idempotencyKey: $key
    ) {
      id status rowCount expiresAt links { name url }
    }
  }`,

  SaveSegment: `mutation SaveSegment(
    $name: String!, $filter: [PeopleSegmentConditionInput!]!, $conditions: [DirectoryConditionInput!],
    $match: String, $shared: Boolean!, $key: String!
  ) {
    savePeopleSegment(
      name: $name, filter: $filter, conditions: $conditions, match: $match, shared: $shared,
      idempotencyKey: $key
    ) { id }
  }`,

  /* Scheduled reports (PEO-069): HR's list, a schedule's history, and the five writes. */
  ReportSchedules: `query ReportSchedules {
    peopleReportSchedules {
      canManage
      schedules {
        id name ownerName paused segmentId segmentName filter { key value }
        kind format fields reason every weekday day hour legalEntityId
        recipients { accountId name }
        lastRun { period missed startedAt finishedAt outcome }
      }
      segments { id name forExport forSummary }
      people { accountId name workEmail }
      legalEntities { id name }
      fields { key label section }
    }
  }`,

  ReportRuns: `query ReportRuns($id: ID!, $before: String) {
    peopleReportRuns(id: $id, before: $before) {
      id name
      runs { period missed startedAt finishedAt outcome recipients { accountId name outcome } }
      next
      total
    }
  }`,

  CreateReportSchedule: `mutation CreateReportSchedule(
    $name: String!, $segmentId: ID, $filter: [ReportConditionInput!], $kind: ReportKind!,
    $format: ReportFormat, $fields: [String!], $reason: String, $every: ReportEvery!,
    $weekday: Int, $day: Int, $hour: Int!, $legalEntityId: ID, $recipients: [ID!]!, $key: String!
  ) {
    createReportSchedule(
      name: $name, segmentId: $segmentId, filter: $filter, kind: $kind, format: $format,
      fields: $fields, reason: $reason, every: $every, weekday: $weekday, day: $day, hour: $hour,
      legalEntityId: $legalEntityId, recipients: $recipients, idempotencyKey: $key
    ) { id }
  }`,

  UpdateReportSchedule: `mutation UpdateReportSchedule(
    $id: ID!, $name: String!, $segmentId: ID, $filter: [ReportConditionInput!], $kind: ReportKind!,
    $format: ReportFormat, $fields: [String!], $reason: String, $every: ReportEvery!,
    $weekday: Int, $day: Int, $hour: Int!, $legalEntityId: ID, $recipients: [ID!]!, $key: String!
  ) {
    updateReportSchedule(
      id: $id, name: $name, segmentId: $segmentId, filter: $filter, kind: $kind, format: $format,
      fields: $fields, reason: $reason, every: $every, weekday: $weekday, day: $day, hour: $hour,
      legalEntityId: $legalEntityId, recipients: $recipients, idempotencyKey: $key
    ) { id }
  }`,

  PauseReportSchedule: `mutation PauseReportSchedule($id: ID!, $key: String!) {
    pauseReportSchedule(id: $id, idempotencyKey: $key) { id }
  }`,

  ResumeReportSchedule: `mutation ResumeReportSchedule($id: ID!, $key: String!) {
    resumeReportSchedule(id: $id, idempotencyKey: $key) { id }
  }`,

  DeleteReportSchedule: `mutation DeleteReportSchedule($id: ID!, $key: String!) {
    deleteReportSchedule(id: $id, idempotencyKey: $key) { id }
  }`,

  // New information in an import's file, and the plan HR approves (docs/ai-settings.md).
  // Proposals and plans cross as JSON.
  ProposeImportFields: `mutation ProposeImportFields($step: String!) {
    proposeImportFields(step: $step)
  }`,

  PlanImport: `mutation PlanImport($input: String!) {
    planImport(input: $input)
  }`,

  RunImport: `mutation RunImport($input: String!, $key: String!) {
    runImport(input: $input, idempotencyKey: $key)
  }`,

  /** An approved import as it runs, and what it did once it has (JSON); polled by its page. */
  ImportRun: `query ImportRun($id: ID!) {
    importRun(id: $id)
  }`,

  /** The company's import running now, or JSON null: another waits for it. */
  ActiveImportRun: `query ActiveImportRun {
    activeImportRun
  }`,

  // Search and export in words (docs/ai-settings.md). Plans cross as JSON; neither writes.
  DirectoryPlan: `query DirectoryPlan($sentence: String!, $remembered: String) {
    peopleDirectoryPlan(sentence: $sentence, remembered: $remembered)
  }`,

  // Smart search's "Remind all" (docs/ai-settings.md): JSON in and out, as the plan.
  RemindDirectory: `mutation RemindDirectory(
    $conditions: String!, $match: String, $search: String, $key: String!
  ) {
    peopleRemindDirectory(conditions: $conditions, match: $match, search: $search, idempotencyKey: $key)
  }`,

  ExportPlan: `query ExportPlan($sentence: String!) {
    peopleExportPlan(sentence: $sentence)
  }`,

  // An export sent to somebody else (design AI13, AI14, MA10). Inputs and
  // answers cross as JSON, as the plan's do.
  ExportSharePreview: `query ExportSharePreview($input: String!) {
    peopleExportSharePreview(input: $input)
  }`,

  ExportShare: `query ExportShare($id: ID!) {
    peopleExportShare(id: $id)
  }`,

  /** Review's Exports (E5): the requests to send this viewer may decide now. */
  ExportSharesToDecide: `query ExportSharesToDecide {
    peopleExportSharesToDecide
  }`,

  /** The same, newest first, a page at a time (JSON: `{ items, next }`). */
  ExportSharesWaiting: `query ExportSharesWaiting($after: String) {
    peopleExportSharesWaiting(after: $after)
  }`,

  ExportRecord: `query ExportRecord($id: ID!) {
    peopleExportRecord(id: $id)
  }`,

  ShareExport: `mutation ShareExport($input: String!, $key: String!) {
    shareExport(input: $input, idempotencyKey: $key)
  }`,

  DecideExportShare: `mutation DecideExportShare($id: ID!, $approve: Boolean!, $note: String, $key: String!) {
    decideExportShare(id: $id, approve: $approve, note: $note, idempotencyKey: $key)
  }`,

  /* The Inbox (INB-020 to INB-029): People's items, and acting on them where they are read. */
  PeopleInbox: `query PeopleInbox {
    peopleInbox
  }`,

  AskForDetails: `mutation AskForDetails($personIds: [ID!]!, $keys: [String!]!, $message: String, $dueOn: String, $key: String!) {
    askForDetails(personIds: $personIds, keys: $keys, message: $message, dueOn: $dueOn, idempotencyKey: $key)
  }`,

  CompleteAsk: `mutation CompleteAsk($id: ID!, $values: String!, $key: String!) {
    completeAsk(id: $id, values: $values, idempotencyKey: $key)
  }`,

  UndoAsk: `mutation UndoAsk($id: ID!, $values: String!, $key: String!) {
    undoAsk(id: $id, values: $values, idempotencyKey: $key) { ok }
  }`,

  ReplyToAsk: `mutation ReplyToAsk($id: ID!, $body: String!, $key: String!) {
    replyToAsk(id: $id, body: $body, idempotencyKey: $key) { ok }
  }`,

  SendBackAsk: `mutation SendBackAsk($id: ID!, $reason: String!, $note: String, $key: String!) {
    sendBackAsk(id: $id, reason: $reason, note: $note, idempotencyKey: $key) { ok }
  }`,

  CancelAsk: `mutation CancelAsk($id: ID!, $note: String, $key: String!) {
    cancelAsk(id: $id, note: $note, idempotencyKey: $key) { ok }
  }`,

  ChangeAskBatch: `mutation ChangeAskBatch($batchId: ID!, $action: String!, $dueOn: String, $personIds: [ID!], $key: String!) {
    changeAskBatch(batchId: $batchId, action: $action, dueOn: $dueOn, personIds: $personIds, idempotencyKey: $key) { ok }
  }`,

  NudgePendingChange: `mutation NudgePendingChange($id: ID!, $key: String!) {
    nudgePendingChange(id: $id, idempotencyKey: $key) { ok }
  }`,

  TakeInboxTask: `mutation TakeInboxTask($itemId: String!, $note: String, $key: String!) {
    takeInboxTask(itemId: $itemId, note: $note, idempotencyKey: $key) { ok }
  }`,

  PeopleDocuments: `query PeopleDocuments($personId: ID) {
    peopleDocuments(personId: $personId)
  }`,

  PeopleDocumentFile: `query PeopleDocumentFile($id: ID!) {
    peopleDocumentFile(id: $id)
  }`,

  StartDocumentUpload: `mutation StartDocumentUpload($personId: ID!, $name: String!, $size: Int!, $key: String!) {
    startDocumentUpload(personId: $personId, name: $name, size: $size, idempotencyKey: $key)
  }`,

  SendDocument: `mutation SendDocument($personId: ID!, $uploadId: ID!, $mode: String!, $message: String, $dueOn: String, $countersign: Boolean, $key: String!) {
    sendDocument(personId: $personId, uploadId: $uploadId, mode: $mode, message: $message, dueOn: $dueOn, countersign: $countersign, idempotencyKey: $key)
  }`,

  ActOnDocument: `mutation ActOnDocument($id: ID!, $action: String!, $name: String, $how: String, $mark: String, $note: String, $key: String!) {
    actOnDocument(id: $id, action: $action, name: $name, how: $how, mark: $mark, note: $note, idempotencyKey: $key) { ok }
  }`,
} as const;

export type OperationName = keyof typeof OPERATIONS;

/** Who the router's safelist and logs know this client as. */
export const CLIENT_NAME = 'kithena-web';
