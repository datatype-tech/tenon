/** Browser API surface. Keep imports explicit to keep the offline editor small. */
export {EditorState, Compartment, StateEffect, StateField, RangeSetBuilder, Prec, EditorSelection, Transaction} from "@codemirror/state"
export {EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  highlightSpecialChars, rectangularSelection, crosshairCursor, dropCursor, tooltips, highlightWhitespace,
  hoverTooltip, showTooltip, Decoration, gutter, GutterMarker, ViewPlugin, showPanel} from "@codemirror/view"
export {history, historyKeymap, defaultKeymap, indentWithTab, toggleComment, undo, redo, undoDepth,
  redoDepth, invertedEffects, isolateHistory, selectLine, indentSelection, moveLineUp, moveLineDown, copyLineDown, insertTab} from "@codemirror/commands"
export {StreamLanguage, HighlightStyle, syntaxHighlighting, bracketMatching, foldGutter, foldKeymap,
  indentOnInput, indentUnit, indentService, foldService, codeFolding, syntaxTree, foldAll, unfoldAll} from "@codemirror/language"
export {autocompletion, completionKeymap, startCompletion, acceptCompletion, closeBrackets, closeBracketsKeymap,
  snippetCompletion, snippet, completeFromList, completionStatus, pickedCompletion} from "@codemirror/autocomplete"
export {search, searchKeymap, openSearchPanel, highlightSelectionMatches, setSearchQuery, SearchQuery} from "@codemirror/search"
export {lintGutter, lintKeymap, setDiagnostics, nextDiagnostic} from "@codemirror/lint"
export {MergeView, unifiedMergeView} from "@codemirror/merge"
export {tags} from "@lezer/highlight"
export {javascript} from "@codemirror/lang-javascript"
export {json, jsonParseLinter} from "@codemirror/lang-json"
export {css} from "@codemirror/lang-css"
export {html} from "@codemirror/lang-html"
export {markdown} from "@codemirror/lang-markdown"

export {
  Activity, AlignLeft, Aperture, Archive, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, AudioLines, Axis3d,
  Blocks, BookOpen, BookOpenText, Box, Boxes, Braces, Brackets, Brush, Bug, Camera, CaseSensitive, Check, CheckCheck,
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsDownUp, ChevronsLeft, Circle, CircleAlert, CircleCheck,
  CircleDot, CircleHelp, CirclePause, CirclePlay, CircleX, Clipboard, ClipboardCopy, Clock3, Cloud, CodeXml, Code,
  Columns2, Command, Compass, Copy, CopyPlus, CornerDownLeft, Cpu, Crosshair, Cuboid, Cylinder, Database, Delete, Diamond,
  Download, Earth, Ellipsis, EllipsisVertical, Eraser, ExternalLink, Eye, EyeOff, File, FileArchive, FileAudio,
  FileBox, FileCode2, FileCog, FileImage, FileJson, FileMusic, FilePlus, FilePlus2, FileSearch, FileText, FileVideo,
  Files, Film, Filter, FlipHorizontal, Focus, Folder, FolderClosed, FolderCog, FolderDown, FolderInput, FolderOpen,
  FolderPlus, Folders, Fullscreen, Gamepad2, Gauge, GitBranch, GitCompare, GitFork, Globe, GraduationCap, Grid2x2,
  Grid3x3, Grip, GripVertical, Hammer, HardDrive, Hash, Headphones, Hexagon, History, House, Image, ImagePlus, Import,
  Info, Keyboard, KeyRound, Landmark, Languages, Layers, Layers3, LayoutDashboard, LayoutGrid, LayoutList, LayoutTemplate,
  Lightbulb, Link, Link2, List, ListFilter, ListTree, LoaderCircle, Lock, LockOpen, LogOut, Map, MapPin, Maximize,
  Maximize2, Menu, MessageSquare, Mic, Minimize, Minimize2, Minus, Monitor, Moon, MoreHorizontal, MousePointer2,
  Move, Move3d, MoveDiagonal, MoveHorizontal, MoveUpRight, Music, Network, Notebook, Orbit, Package, PackageOpen,
  PanelBottom, PanelLeft, PanelRight, PanelsTopLeft, Palette, Pause, PenLine, Pencil, PencilLine, PencilRuler, Pin,
  Pipette, Play, Plus, PlusSquare, Pointer, Power, Radio, RectangleHorizontal, Redo2, RefreshCcw, RefreshCw, Regex,
  Replace, ReplaceAll, Rotate3d, RotateCcw, RotateCw, Route, Rows2, Ruler, Save, SaveAll, Scale3d, Scan,
  ScanEye, ScanLine, ScrollText, Search, Send, Server, Settings, Settings2, Shapes, Share2, ShieldCheck, SkipForward,
  SlidersHorizontal, SlidersVertical, Smartphone, Sparkles, SplitSquareHorizontal, Square, SquareCode, SquareFunction,
  SquareMousePointer, SquareTerminal, Star, StepForward, Sun, SunMedium, SwatchBook, Table2, Tag, Target, Terminal,
  TextCursorInput, TextSearch, Timer, ToggleLeft, ToggleRight, Trash, Trash2, TreePine, TriangleAlert, Type,
  Undo2, Unlink, Upload, User, Variable, Video, View, Volume2, WandSparkles, WholeWord, Wrench, WrapText, X,
  Zap, ZoomIn, ZoomOut
} from "lucide"

export {zipSync,unzipSync} from "fflate"
