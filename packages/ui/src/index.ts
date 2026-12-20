/**
 * Reach UI, the shared design system.
 *
 * Published as `@reach/ui` until the rename reaches the services.
 *
 * Presentation only. This package knows nothing about People, Time Off, or any
 * other module: it imports no contract, no domain type, and no data client, so
 * a module that is sold on its own still gets the whole system. Anything that
 * needs to know what a leave request *is* belongs in that module's app layer,
 * composed out of these parts.
 */

export {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './components/accordion/accordion';
export type { AccordionProps, AccordionTriggerProps } from './components/accordion/accordion';

export { Alert, EmptyState, Skeleton } from './components/feedback/feedback';
export type { SkeletonProps } from './components/feedback/feedback';
export type { AlertProps, EmptyStateProps } from './components/feedback/feedback';

export {
  NotificationCenter,
  NotificationGroup,
  NotificationItem,
  NotificationPanel,
} from './components/notification-center/notification-center';
export type {
  NotificationCenterProps,
  NotificationGroupProps,
  NotificationItemProps,
  NotificationPanelProps,
} from './components/notification-center/notification-center';

export {
  AssistantComposer,
  AssistantCard,
  AssistantLabel,
  AssistantActivity,
  AssistantLauncher,
  AssistantMark,
  AssistantOffer,
  AssistantMessage,
  AssistantPanel,
  AssistantSource,
  AssistantSources,
  AssistantStep,
  AssistantSteps,
  AssistantSuggestion,
  AssistantSuggestions,
} from './components/assistant/assistant';
export type {
  AssistantCardProps,
  AssistantComposerProps,
  AssistantActivityProps,
  AssistantLauncherProps,
  AssistantMessageProps,
  AssistantOfferProps,
  AssistantPanelProps,
  AssistantSourceProps,
  AssistantSuggestionProps,
} from './components/assistant/assistant';

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogIcon,
  AlertDialogTitle,
  AlertDialogTrigger,
} from './components/alert-dialog/alert-dialog';
export type { AlertDialogIconProps } from './components/alert-dialog/alert-dialog';

export {
  ActionSheet,
  ActionSheetContent,
  ActionSheetItem,
  ActionSheetTrigger,
} from './components/action-sheet/action-sheet';
export type {
  ActionSheetContentProps,
  ActionSheetItemProps,
  ActionSheetProps,
} from './components/action-sheet/action-sheet';

export {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbMenu,
  BreadcrumbPage,
  BreadcrumbSeparator,
  filterSiblings,
} from './components/breadcrumb/breadcrumb';
export type { BreadcrumbMenuProps } from './components/breadcrumb/breadcrumb';
export type { BreadcrumbItemProps, BreadcrumbLinkProps } from './components/breadcrumb/breadcrumb';

export {
  Calendar,
  addDays,
  addMonths,
  formatIsoDate,
  parseIsoDate,
} from './components/calendar/calendar';
export type {
  CalendarDayStyle,
  CalendarMarker,
  CalendarProps,
  CalendarTone,
  DateRange,
  IsoDate,
} from './components/calendar/calendar';

export {
  ChatComposer,
  ChatDivider,
  ChatLog,
  ChatMessage,
  ChatTyping,
} from './components/chat/chat';
export type {
  ChatComposerProps,
  ChatLogProps,
  ChatMessageProps,
  ChatTypingProps,
} from './components/chat/chat';
export { ChatWindow } from './components/chat/chat-window';
export type { ChatWindowProps } from './components/chat/chat-window';

export {
  BarChart,
  ChartDataTable,
  ChartLegend,
  FunnelChart,
  HeatmapChart,
  HorizontalBarChart,
  Sparkline,
  StackedBarChart,
  TrendChart,
} from './components/chart/chart';
export type {
  BarChartProps,
  ChartInteractionProps,
  ChartLegendItem,
  ChartPoint,
  ChartWindow,
  ChartTone,
  FunnelChartProps,
  FunnelStage,
  HeatmapCell,
  HeatmapChartProps,
  HorizontalBarChartProps,
  SparklineProps,
  StackedBarChartProps,
  StackedSeries,
  TrendChartProps,
} from './components/chart/chart';

export { RangeChart } from './components/chart/range-chart';
export type { RangeBand, RangeChartProps } from './components/chart/range-chart';

export { ScatterChart } from './components/chart/scatter-chart';
export type { ScatterChartProps, ScatterPoint } from './components/chart/scatter-chart';

export { WaterfallChart } from './components/chart/waterfall-chart';
export type { WaterfallChartProps, WaterfallStep } from './components/chart/waterfall-chart';

export { TimelineChart } from './components/chart/timeline-chart';
export type {
  TimelineChartProps,
  TimelineDragMode,
  TimelineEntry,
  TimelineMarker,
  TimelineMove,
  TimelineRow,
  TimelineSeparator,
  TimelineUnit,
  TimelineVariant,
} from './components/chart/timeline-chart';

// Its own module: a page with no donut never fetches it.
export { DonutChart } from './components/chart/donut-chart';
export type { DonutChartProps, DonutSlice } from './components/chart/donut-chart';

export { ChartCard } from './components/chart/chart-card';
export type { ChartCardProps } from './components/chart/chart-card';

export { ComboChart } from './components/chart/combo-chart';
export type { ComboChartProps, ComboPoint } from './components/chart/combo-chart';

export { StackedAreaChart } from './components/chart/stacked-area-chart';
export type { StackedAreaChartProps } from './components/chart/stacked-area-chart';

export { Gauge } from './components/chart/gauge';
export type { GaugeProps } from './components/chart/gauge';

export { RadarChart } from './components/chart/radar-chart';
export type { RadarChartProps, RadarSeries } from './components/chart/radar-chart';

export { TreemapChart } from './components/chart/treemap-chart';
export type { TreemapChartProps, TreemapItem } from './components/chart/treemap-chart';

export { HistogramChart } from './components/chart/histogram-chart';
export type { HistogramChartProps } from './components/chart/histogram-chart';
export { binValues, linearFit, squarify } from './components/chart/geometry';
export type { BinOptions, HistogramBin } from './components/chart/geometry';

export { CohortChart } from './components/chart/cohort-chart';
export type { CohortChartProps, CohortRow } from './components/chart/cohort-chart';

export { RangeBar } from './components/chart/range-bar';
export type { RangeBarProps, RangeBarSegment } from './components/chart/range-bar';

export { BulletChart } from './components/chart/bullet-chart';
export type { BulletChartProps, BulletMeasure } from './components/chart/bullet-chart';

export { CalendarHeatmap } from './components/chart/calendar-heatmap';
export type { CalendarDay, CalendarHeatmapProps } from './components/chart/calendar-heatmap';

export { BubbleChart } from './components/chart/bubble-chart';
export type { BubbleChartProps, BubblePoint } from './components/chart/bubble-chart';

export { Dropzone } from './components/dropzone/dropzone';
export type { DropzoneProps } from './components/dropzone/dropzone';

export { SortableList } from './components/sortable/sortable';
export type {
  SortableAppearance,
  SortableItem,
  SortableListProps,
  SortableMove,
} from './components/sortable/sortable';

export { Stepper } from './components/stepper/stepper';
export { SignaturePad } from './components/signature-pad/signature-pad';
export type { SignaturePadProps } from './components/signature-pad/signature-pad';
export { SIGNATURE_STYLE_LABEL, Signature, signatureFont } from './components/signature/signature';
export type {
  SignatureProps,
  SignatureStyle,
  SignatureValue,
} from './components/signature/signature';
export { AdoptSignatureDialog, SignatureInput } from './components/signature/adopt-signature';
export { PdfPages } from './components/pdf-pages/pdf-pages';
export type { PdfPage, PdfPagesProps } from './components/pdf-pages/pdf-pages';
export { PlacementLayer } from './components/placement-layer/placement-layer';
export {
  allRequiredFilled,
  isFilled,
  nextToFill,
  readingOrder,
  type Placed,
} from './lib/placement';
export type { PlacedBox, PlacementLayerProps } from './components/placement-layer/placement-layer';
export type { StepStatus, StepperProps, StepperStep } from './components/stepper/stepper';

export { CopyButton, CopyField, useClipboard } from './components/clipboard/clipboard';
export type {
  ClipboardStatus,
  CopyButtonProps,
  CopyFieldProps,
  UseClipboardOptions,
  UseClipboardResult,
} from './components/clipboard/clipboard';

export { Combobox } from './components/combobox/combobox';
export type { ComboboxOption, ComboboxProps } from './components/combobox/combobox';

// The palette itself is `@reach/ui/command-palette`, fetched by an app when it
// is first opened: whatever is exported here is in every page's first load.
// Its items and their matching are here.
export { filterCommands } from './components/command-palette/filter';
export type { CommandItem } from './components/command-palette/filter';
export type {
  CommandPaletteProps,
  CommandProps,
} from './components/command-palette/command-palette';

export { Carousel, nearestSlide, scrollEdges } from './components/carousel/carousel';
export type { CarouselProps } from './components/carousel/carousel';

export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from './components/context-menu/context-menu';
export type {
  ContextMenuItemProps,
  ContextMenuTriggerProps,
} from './components/context-menu/context-menu';

export { DatePicker, defaultPresets } from './components/date-picker/date-picker';
export type { DatePickerPreset, DatePickerProps } from './components/date-picker/date-picker';

export { Avatar, AvatarGroup } from './components/avatar/avatar';
export type { AvatarGroupProps, AvatarProps } from './components/avatar/avatar';

export { ReachLogo, ReachMark, ReachWordmark } from './brand/reach-logo';
export type { ReachLogoProps, ReachMarkProps, ReachWordmarkProps } from './brand/reach-logo';
export { AppMark } from './brand/app-mark';
export type { AppMarkProps, ThirdPartyApp } from './brand/app-mark';
export { KithenaLogo, KithenaMark, KithenaWordmark } from './brand/kithena-logo';
export type {
  KithenaLogoProps,
  KithenaMarkProps,
  KithenaWordmarkProps,
} from './brand/kithena-logo';

export { Badge } from './components/badge/badge';
export type { BadgeProps } from './components/badge/badge';

export { Banner } from './components/banner/banner';
export type { BannerProps } from './components/banner/banner';

export { Button } from './components/button/button';
export type { ButtonProps, ButtonVariants } from './components/button/button';

export { FloatingButton, SpeedDial } from './components/floating-button/floating-button';
export type {
  FloatingButtonProps,
  SpeedDialAction,
  SpeedDialProps,
} from './components/floating-button/floating-button';

export {
  ActionCard,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardToolbar,
  CardTitle,
} from './components/card/card';
export type { ActionCardProps, CardProps } from './components/card/card';

export { Checkbox, CheckboxCard } from './components/checkbox/checkbox';
export type { CheckboxCardProps, CheckboxProps } from './components/checkbox/checkbox';

export { Chip, ChipGroup, ChipGroupItem, ChipRow } from './components/chip/chip';
export type {
  ChipGroupItemProps,
  ChipGroupProps,
  ChipProps,
  ChipRowProps,
} from './components/chip/chip';

export { CoachMark, CoachMarkDot } from './components/coach-mark/coach-mark';
export type { CoachMarkProps } from './components/coach-mark/coach-mark';

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './components/dialog/dialog';

export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './components/dropdown-menu/dropdown-menu';
export type {
  DropdownMenuCheckboxItemProps,
  DropdownMenuProps,
} from './components/dropdown-menu/dropdown-menu';

export {
  Field,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldLabel,
} from './components/field/field';
export type { FieldLabelProps, FieldProps } from './components/field/field';

export { FileUploader, displayName } from './components/file-uploader/file-uploader';
export type {
  FileRejection,
  FileUploaderProps,
  UploadItem,
  UploadStatus,
} from './components/file-uploader/file-uploader';

export {
  FormSaveBar,
  FormSection,
  FormSections,
  PinnedBar,
} from './components/form-sections/form-sections';
export type {
  FormSaveBarProps,
  FormSectionProps,
  PinnedBarProps,
} from './components/form-sections/form-sections';

export { AvatarUploader, ImageUploader } from './components/image-uploader/image-uploader';
export type {
  AvatarUploaderProps,
  ImageUploaderProps,
  ImageUploadRejection,
  UploadedImage,
} from './components/image-uploader/image-uploader';

export { Kanban } from './components/kanban/kanban';
export type {
  KanbanAction,
  KanbanAutoScroll,
  KanbanCardTone,
  KanbanColumnDef,
  KanbanDragActivator,
  KanbanHandlePosition,
  KanbanMotion,
  KanbanMove,
  KanbanProps,
  KanbanSelection,
} from './components/kanban/kanban';

export { Input, Textarea } from './components/input/input';
export type { InputProps, TextareaProps } from './components/input/input';

export { Country, countryFlag } from './components/country/country';
export type { CountryProps } from './components/country/country';
export { Kbd, KbdShortcut, chordOf, keysOfChord } from './components/kbd/kbd';
export type { KbdProps, KbdShortcutProps } from './components/kbd/kbd';

export { Nav, NavGroup, NavItem, NavList, TertiaryNav } from './components/nav/nav';
export type {
  NavGroupProps,
  NavItemProps,
  NavListProps,
  NavProps,
  TertiaryNavProps,
} from './components/nav/nav';

export type { TertiaryNavItem, TertiaryNavStatus } from './components/nav/nav';
export { TertiaryNavMenu } from './components/nav/tertiary-nav-menu';
export type { TertiaryNavMenuProps } from './components/nav/tertiary-nav-menu';

export { GroupedNav, filterNavGroups } from './components/nav/grouped-nav';

export { MegaMenu } from './components/nav/mega-menu';
export type { MegaMenuProps } from './components/nav/mega-menu';
export type {
  GroupedNavGroup,
  GroupedNavItem,
  GroupedNavProps,
} from './components/nav/grouped-nav';

export { AppBar, AppBarBack, NavRail, TabBar, TabBarItem } from './components/app-bar/app-bar';
export type {
  AppBarBackProps,
  AppBarProps,
  NavRailProps,
  TabBarItemProps,
  TabBarProps,
} from './components/app-bar/app-bar';

export { AutoGrid, Container, Inline, Split, Stack } from './components/layout/layout';
export { Widget, WidgetGrid, WIDGET_LIMIT, widgetSpan } from './components/widget/widget';
export type { WidgetGridProps, WidgetProps } from './components/widget/widget';
export type {
  AutoGridProps,
  ContainerProps,
  Gap,
  InlineProps,
  SplitProps,
  StackProps,
} from './components/layout/layout';

export { Money, minorUnitsToDecimalString } from './components/money/money';

export { NumberField } from './components/number-field/number-field';
export type { NumberFieldProps } from './components/number-field/number-field';

export { OrgChart } from './components/org-chart/org-chart';
export type {
  OrgChartProps,
  OrgFocusMode,
  OrgMove,
  OrgNode,
  OrgNodeEvents,
  OrgNodeInfo,
  OrgStatusTone,
  OrgViewerRole,
} from './components/org-chart/org-chart';

export {
  PasswordField,
  defaultPasswordRequirements,
} from './components/password-field/password-field';
export type {
  PasswordFieldProps,
  PasswordRequirement,
} from './components/password-field/password-field';

export { PinInput } from './components/pin-input/pin-input';
export type { PinInputProps } from './components/pin-input/pin-input';
export type { MoneyProps } from './components/money/money';

export { ListDetail } from './components/list-detail/list-detail';
export type { ListDetailProps } from './components/list-detail/list-detail';

export { List, ListItem } from './components/list-item/list-item';
export type { ListItemProps, ListProps, SwipeAction } from './components/list-item/list-item';

export {
  ModalPage,
  ModalPageBody,
  ModalPageClose,
  ModalPageContent,
  ModalPageFooter,
  ModalPageHeader,
  ModalPageTrigger,
} from './components/modal-page/modal-page';
export type {
  ModalPageContentProps,
  ModalPageHeaderProps,
} from './components/modal-page/modal-page';

export {
  PageHeader,
  PageHeaderFrame,
  PageLayout,
  PageSection,
  tallyFigures,
  Toolbar,
  usePageHeaderFrame,
  useRailCaptions,
  useRailCollapsed,
  useSidebarPanel,
} from './components/page-layout/page-layout';
export type {
  PageHeaderFrameProps,
  PageHeaderFigure,
  PageHeaderProps,
  PageLayoutProps,
  PageRailCollapse,
  PageSectionProps,
  ToolbarProps,
} from './components/page-layout/page-layout';

export { Pagination, paginationRange } from './components/pagination/pagination';
export type { PaginationProps } from './components/pagination/pagination';

export {
  Popover,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from './components/popover/popover';
export type { PopoverContentProps, PopoverProps } from './components/popover/popover';

export { ViewMenu, ViewMenuSection } from './components/view-menu/view-menu';
export type { ViewMenuProps, ViewMenuSectionProps } from './components/view-menu/view-menu';

export { HoverCard, HoverCardContent, HoverCardTrigger } from './components/hover-card/hover-card';
export { IconList, IconListItem, IconTile } from './components/icon-list/icon-list';
export type {
  IconListItemProps,
  IconListProps,
  IconTileProps,
} from './components/icon-list/icon-list';
export type { HoverCardProps, HoverCardTriggerProps } from './components/hover-card/hover-card';

export { CircularProgress, Progress } from './components/progress/progress';

export { Reveal, staggerStyle, useArrival } from './components/reveal/reveal';
export type { RevealProps } from './components/reveal/reveal';

export {
  RichTextContent,
  RichTextEditor,
  preloadRichTextEditor,
} from './components/rich-text/rich-text';
export type { RichTextEditorProps, RichTextGroup } from './components/rich-text/rich-text';
export type {
  CircularProgressProps,
  ProgressProps,
  ProgressSegment,
} from './components/progress/progress';

export { RadioCard, RadioGroup, RadioGroupItem } from './components/radio-group/radio-group';

export { Rating } from './components/rating/rating';
export type { RatingProps } from './components/rating/rating';
export type { RadioCardProps, RadioGroupItemProps } from './components/radio-group/radio-group';

export { ScrollArea, ScrollBar } from './components/scroll-area/scroll-area';
// The count itself is drawn by the rail, fetched as a list is scrolled
// (`lazy-rail.tsx`): exported here, it would be in every page's first load.
export { ScrollPositionRail } from './components/scroll-position/scroll-position-rail';
export type { ScrollPositionProps } from './components/scroll-position/scroll-position';
export {
  VirtualList,
  type VirtualListHandle,
  type VirtualListProps,
  type VirtualRowProps,
} from './components/virtual-list/virtual-list';
export type { ScrollAreaProps } from './components/scroll-area/scroll-area';

export {
  SegmentedControl,
  SegmentedControlItem,
} from './components/segmented-control/segmented-control';
export type {
  SegmentedControlItemProps,
  SegmentedControlProps,
} from './components/segmented-control/segmented-control';

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './components/select/select';
export type { SelectTriggerProps } from './components/select/select';

export { Separator } from './components/separator/separator';
export type { SeparatorProps } from './components/separator/separator';

export {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './components/sheet/sheet';
export type { SheetContentProps } from './components/sheet/sheet';

export { Slider } from './components/slider/slider';
export type { SliderProps } from './components/slider/slider';

export { Stat } from './components/stat/stat';
export { AnimatedNumber } from './components/stat/animated-number';
export type { AnimatedNumberProps } from './components/stat/animated-number';
export type { StatProps } from './components/stat/stat';

export { Spinner } from './components/spinner/spinner';
export type { SpinnerProps } from './components/spinner/spinner';

export { Switch } from './components/switch/switch';
export type { SwitchProps } from './components/switch/switch';

export { Tabs, TabsContent, TabsList, TabsTrigger } from './components/tabs/tabs';

export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from './components/table/table';
export type {
  SortDirection,
  TableCellProps,
  TableHeadProps,
  TableProps,
  TableRowProps,
} from './components/table/table';

export { ColumnChooser, orderColumns } from './components/table/column-chooser';
export type {
  ColumnChoice,
  ColumnChooserProps,
  ColumnChooserValue,
} from './components/table/column-chooser';

export { FilterBuilder, isConditionComplete } from './components/filter-builder/filter-builder';
export type {
  FilterBuilderProps,
  FilterCondition,
  FilterField,
  FilterGroup,
  FilterOperator,
  FilterSubgroup,
  FilterValueKind,
} from './components/filter-builder/filter-builder';
export {
  addCondition as addFilterCondition,
  addGroup as addFilterGroup,
  conditionsOf as filterConditions,
  describeFilter,
  removeItem as removeFilterItem,
  setMatch as setFilterMatch,
  updateCondition as updateFilterCondition,
} from './components/filter-builder/filter-model';

export { DataTable } from './components/table/data-table';
export { BulkBar } from './components/table/bulk-bar';
export { RowMenu } from './components/table/row-menu';
export type {
  DataColumn,
  DataTableHandle,
  DataTableProps,
  DataTableReorder,
  DataTableSort,
} from './components/table/data-table';

export { KeyValues } from './components/key-values/key-values';
export type { KeyValueItem, KeyValuesProps } from './components/key-values/key-values';

/*
 * Record patterns: the parts an HR screen is built from that are not HR.
 * Each describes a need any product with records has — a value that changes
 * on a date, a value that is hidden until asked for, a before and after —
 * and none of them knows whose record it is.
 */
export {
  AccessMatrix,
  AccessStrip,
  accessLevel,
  toggleAccess,
  withAccessLevel,
} from './components/access-matrix/access-matrix';
export type {
  AccessAudience,
  AccessColumn,
  AccessLevel,
  AccessMatrixProps,
  AccessStripProps,
  AccessValue,
} from './components/access-matrix/access-matrix';

export { ChangeDiff } from './components/change-diff/change-diff';
export type { ChangeDiffItem, ChangeDiffProps } from './components/change-diff/change-diff';

export { CompletenessMeter } from './components/completeness-meter/completeness-meter';
export type {
  CompletenessMeterProps,
  CompletenessSegment,
} from './components/completeness-meter/completeness-meter';

export { EffectiveValue } from './components/effective-value/effective-value';
export type { EffectiveValueProps } from './components/effective-value/effective-value';

export { FieldRow } from './components/field-row/field-row';
export type { FieldRowProps } from './components/field-row/field-row';

export { ImportSummary } from './components/import-summary/import-summary';
export type {
  ImportSummaryProps,
  ImportSummaryTile,
  ImportSummaryTone,
} from './components/import-summary/import-summary';

export { InlineCell } from './components/inline-cell/inline-cell';
export type { InlineCellProps, InlineCellStatus } from './components/inline-cell/inline-cell';

export { MaskedValue, timeLeft } from './components/masked-value/masked-value';
export type { MaskedValueProps } from './components/masked-value/masked-value';

export { MergeCompare } from './components/merge-compare/merge-compare';
export type { MergeCompareProps, MergeCompareRow } from './components/merge-compare/merge-compare';

export { PersonCard } from './components/person-card/person-card';
export type { PersonCardProps } from './components/person-card/person-card';

export { QuickLook } from './components/quick-look/quick-look';
export type { QuickLookProps } from './components/quick-look/quick-look';

export { SectionEditor, SectionEditorPart } from './components/section-editor/section-editor';
export type {
  SectionEditorProps,
  SectionEditorSection,
} from './components/section-editor/section-editor';

export { SettingsCard } from './components/settings-card/settings-card';
export type { SettingsCardProps } from './components/settings-card/settings-card';

export { KeyRecorder } from './components/shortcuts/key-recorder';
export type { KeyRecorderProps } from './components/shortcuts/key-recorder';
// The dialog itself from `@reach/ui/shortcuts-dialog`: opened on `?`, so no page's first load carries it.
export type { ShortcutGroup, ShortcutsDialogProps } from './components/shortcuts/shortcuts-dialog';

export { TreeView } from './components/tree-view/tree-view';
export type { TreeViewNode, TreeViewProps } from './components/tree-view/tree-view';

export { Scheduler } from './components/scheduler/scheduler';
export type {
  SchedulerColumn,
  SchedulerEvent,
  SchedulerProps,
  SchedulerRow,
  SchedulerSummaryRow,
  SchedulerTone,
} from './components/scheduler/scheduler';
export { dayColumns, formatMinutes } from './components/scheduler/scheduler-model';
export type { DayColumn, Minutes } from './components/scheduler/scheduler-model';

export {
  CurrencyField,
  PhoneField,
  SearchField,
  commonDialCodes,
} from './components/typed-fields/typed-fields';
export type {
  CurrencyFieldProps,
  DialCode,
  PhoneFieldProps,
  SearchFieldProps,
} from './components/typed-fields/typed-fields';

export { TagsInput, isEmailish } from './components/tags-input/tags-input';
export type { TagsInputProps } from './components/tags-input/tags-input';

export { Timeline, TimelineItem } from './components/timeline/timeline';
export type { TimelineItemProps } from './components/timeline/timeline';

export { SlotPicker } from './components/slot-picker/slot-picker';
export type { SlotPickerProps } from './components/slot-picker/slot-picker';
export { TimePicker, formatTime, parseTime, timeSlots } from './components/time-picker/time-picker';
export type { TimePickerProps } from './components/time-picker/time-picker';

export { ToastProvider, ToastViewport, useToast } from './components/toast/toast';
export type { ToastOptions, ToastTone } from './components/toast/toast';

export { Toggle, ToggleGroup, ToggleGroupItem } from './components/toggle/toggle';
export type { ToggleGroupItemProps, ToggleProps } from './components/toggle/toggle';

export { Tooltip, TooltipProvider } from './components/tooltip/tooltip';
export type { TooltipProps } from './components/tooltip/tooltip';

export { iconGroups, iconNames, icons } from './icons/index';
export type { IconGroup, IconName, LucideIcon } from './icons/index';

export { brandRamp } from './lib/brand-ramp';
export { cn } from './lib/cn';
export { englishOf, interpolate, setTranslate, translator } from './lib/i18n';
export type { Plural, T, Translate, TranslateVars } from './lib/i18n';
export {
  dateFormat,
  formatList,
  formatNumber,
  formatRelative,
  inSentence,
  languageName,
  locale,
  numberFormat,
  regionName,
  setLocale,
} from './lib/intl';
export {
  LIST_KEYS,
  armSequence,
  isCharacterChord,
  keysOf,
  pressed,
  runScreenCommand,
  screenCommands,
  sequenceArmed,
  setShortcutKeys,
  shortcutKeys,
  useScreenCommand,
  useScreenCommands,
  useShortcutKeys,
} from './lib/shortcut-keys';
export type { RowAction, ScreenCommand, ShortcutKeys } from './lib/shortcut-keys';
export { PortalContainerProvider, usePortalContainer } from './lib/portal-container';

export {
  breakpointQuery,
  useBreakpoint,
  useCoarsePointer,
  useCoarsePointerAt,
  useMediaQuery,
  usePrefersReducedMotion,
} from './lib/use-media-query';
export type { Breakpoint } from './lib/use-media-query';

export { useInView } from './lib/use-in-view';
export { usePages } from './lib/use-pages';
export type { LoadedPage } from './lib/use-pages';
export { PINNED_BAR, useClearOfPinned } from './lib/pinned';
export type { UseInViewOptions } from './lib/use-in-view';

/*
 * The motion primitives.
 *
 * Exported because a module composing its own screens needs the same physics
 * the system's components use. A module that reaches for a second spring
 * implementation is a module whose panels settle at a different rate than the
 * rest of the product, which is exactly the kind of incoherence a design system
 * exists to prevent.
 */
export {
  isSpringSettled,
  projectMomentum,
  rubberband,
  springEasing,
  springSettleTime,
  springs,
  stepSpring,
} from './lib/spring';
export type { SpringConfig, SpringName, SpringState } from './lib/spring';

export { useDragDismiss } from './lib/use-drag-dismiss';
export type { DragAxis, UseDragDismissOptions, UseDragDismissResult } from './lib/use-drag-dismiss';
