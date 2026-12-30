import {blobBytes} from "../platform/blob.ts";
import {hidePopup,openPopover,showPopup} from "./popovers.ts";
import {guardWebGuest,webGuestBlocked,webGuestMenu} from "./web-guest.ts";
import {applyLanguage,language,localized,subscribeLanguage,tr} from "./i18n.ts";
import {liteCommand,liteMenu,professionalObject,rememberMode} from "./workspace-mode.ts";
import {cardHints,chromeText} from "./chrome-text.ts";
import {migrationNotice,unavailableCopy} from "./local-copy-status.ts";
import { captureClipboard, captureTopicClipboard, prepareClipboardCut, prepareDragCopies, decodeClipboard, duplicateClipboardSelection, pasteClipboard, pasteTopicClipboard } from "../features/clipboard.ts";
import type {ClipboardFragment} from "../features/clipboard.ts";
import {editablePictureTarget,picturePaste,pictureTarget,watchPictureTarget,type PictureTarget} from "./picture-target.ts";
import {configurePicture,viewOriginal} from "./node-picture-dialog.ts";
import {createPictureGrips,type PictureFocus} from "./node-picture-grips.ts";
import {imageOptions as nodeImageOptions,pictureSize,withFlowPicture,withTopicImage} from "../features/node-picture.ts";
import type {NodeImageSettings} from "../core/document.ts";
import {canvasClipboardContents,clipboardAnimation,readCanvasClipboard,readClipboardContents,readClipboardTransfer,setClipboardContents,writeClipboardContents} from "../platform/canvas-clipboard.ts";
import type {CanvasClipboardData,ClipboardContents} from "../platform/canvas-clipboard.ts";
import { allocateId } from "../core/id.ts";
import {scheduleRows} from "../features/mindmap-schedule.ts";
import {cellAt,cellRange,createTable,type CellAddress} from "../features/table.ts";
import {isComponent,isComponentOrGantt} from "../features/components.ts";
import {ganttProperties,GanttSelection,taskProperties} from "./gantt-properties.ts";
import {boardSource,canEditChart,chartFor,currentChart,isChart,projectBoardChart,type ChartObject} from "../features/board-gantt.ts";
import {taskKey} from "../features/task-view.ts";
import {createSection,sectionAround,sectionContains,sectionContent} from "../features/sections.ts";
import {DEFAULT_SECTION_TITLE,type SectionObject} from "../core/section.ts";
import {hitTableDivider} from "../features/table-geometry.ts";
import {CanvasTables} from "./table-editor.ts";
import {markdownState,pastedMarkdownTable} from "../features/markdown-format.ts";
import {pastedJsonDocument} from "../features/json-document.ts";
import type {MarkdownAction} from "../features/markdown-format.ts";
import {FILE_ASSET_MIME,IMAGE_MIMES,flowLabelDefaults,isCard,isGantt,isImageAsset,isRecord} from "../core/document.ts";
import type {CardObject} from "../core/document.ts";
import {MAX_CARD_TEXT} from "../core/card.ts";
import {CalculatorSelection} from "./calculator-editor.ts";
import {calculatorMetrics} from "../features/calculator-layout.ts";
import type {CardKind} from "../core/card.ts";
import {cardPatches,commitResources,commitTierList} from "../features/card-resources.ts";
import {fileInsertion,markdownFile,readMarkdownDrop,suppliedFiles,type ReadMarkdownFiles} from "./markdown-files.ts";
import type {CardMedia} from "../core/card.ts";
import {cardLayout,cardName,cardInk,cardOffsetAt,changeJsonView,stickyLinkAt,stickyLinkHref,defaultStickyFill,fittedCard,isPlainSticky,newCard,newPastedSticky,withCardPaper} from "../features/card-content.ts";
import {convertTextAndSticky,textConversionLabels,textConversionTarget} from "../features/text-conversion.ts";
import {cardCapabilities,stickyCapabilities,cardEditPan,editBoxPan,styledCard} from "./card-editor.ts";
import {CanvasCodeCopies} from "./canvas-code-copies.ts";
import {placementBox,stickyColors,PlacementPreview} from "./text-placement.ts";
import {bindCreationPreferences} from "./creation-preferences.ts";
import {readComponentDock} from "./component-dock.ts";
import {desktopPanelSession} from "./desktop-panels.ts";
import {desktopPinPicker} from "./desktop-pin-picker.ts";
import {desktopEmbed} from "./desktop-embed.ts";
import {desktopPins} from "./desktop-pins.ts";
import {readLayout,defaultLayout} from "./desktop-layout.ts";
import {desktopLayoutController} from "./desktop-layout-controller.ts";
import {bindCanvasBackground,bindCanvasSwitch,bindDockStyle,bindGroupIsolationPreferences,bindNoteStyle,bindSelectionPreferences,bindSounds} from "./canvas-preferences.ts";
import {bindSurface,resolveSurface,type SurfaceState} from "./canvas-surface.ts";
import {bindFieldSounds,editorSounds} from "./editor-sounds.ts";
import {themes} from "./settings-catalog.ts";
import {drawingTheme,drawingThemes} from "../renderers/drawing-theme.ts";
import {prepareWriting,refreshWriting,writingState} from "./handwriting.ts";
import {downloadsWriting} from "../platform/windows-writing.ts";
import {placementDragged} from "../features/placement.ts";
import type {History} from "../core/history.ts";
import {localToWorld,worldToLocal} from "../core/geometry.ts";
import {PathInput} from "../features/path-input.ts";
import {MAX_PATH_VERTICES} from "../core/document.ts";
import type {VectorPath} from "../core/document.ts";
import { InkInput } from "../features/ink-input.ts";
import { eraserHitsInk,isHighlighter } from "../features/ink.ts";
import { inkToolbar } from "./ink-toolbar.ts";
import { LaserPointer } from "./laser-pointer.ts";
import {parsePressureSettings,pressureStorageKey,selectedCurve} from "./ink-pressure.ts";
import {bindLatex,latexStorageKey,parseLatexSettings} from "./latex.ts";
import {dockStorageKey,parseDockPreferences} from "./dock-preferences.ts";
import {Shortcuts,shortcutStorageKey} from "./shortcuts.ts";
import {bindFullscreen} from "./fullscreen.ts";
import {scope as keyScope,type ShortcutScope} from "./shortcut-commands.ts";
import type { InkAction,InkPointer } from "../features/ink-input.ts";
import { arrangeSelection, canArrange, isArrangeCommand } from "../features/arrange.ts";
import {alignDesktopTopics,desktopMenuSections,geometryArrangeGroups,layerArrangeGroup} from "./desktop-menus.ts";
import {menuBranch,menuGroups,selectionMenu} from "./context-menu.ts";
import type {ArrangeMenuCommand,DesktopMenuCommand,DesktopMenuKind} from "./desktop-menus.ts";
import { DEFAULT_MIND_LAYOUT,MIND_LAYOUTS,objectAssetIds,objectById } from "../core/document.ts";
import type {RescueIssue} from "../core/document-rescue.ts";
import {markRescuedBoard} from "./rescue-markers.ts";
import {mindExample} from "./mind-examples.ts";
import type { ChangeSet } from "../core/history.ts";
import type { BoardDocument,BoardObject,Connector,Id,ImageObject,MindMap,ShapeObject,TextObject } from "../core/document.ts";
import {SmoothZoom} from "./smooth-zoom.ts";
import {bindMotionPreference,motionAllowed} from "./motion-preference.ts";
import {CameraResolution} from "./camera-resolution.ts";
import {boardSearch} from "./board-search-controller.ts";
import type {SearchHit} from "../features/board-search.ts";
import {dragDamage,sameDragSelection} from "./drag-damage.ts";
import {MotionCost} from "./motion-cost.ts";
import {wheelZoomFactor} from "../session/navigation.ts";
import {bindZoomWheel,isCanvasNavigation,wheelPreference,wheelIntent,webkitPinch,zoomLabel,zoomStep} from "./canvas-navigation.ts";
import { boxBounds,boxIntersectsRect,clientToScreen,normalizeWheel,panBy,rectBetween,screenToWorld,worldToScreen,ZOOM } from "../core/geometry.ts";
import type { Box,Camera,Point,Rect } from "../core/geometry.ts";
import {flowGroupOf,groupUnit,selectionGroupOf} from "../core/flow-groups.ts";
import { EditorSession } from "../session/editor.ts";
import type {DragSetup,NudgeGesture} from "../session/editor.ts";
import {liveProperties,publishingProperty,resetPropertyPanel} from "./property-draft.ts";
import {pathFrame,pathHandleBox,pathStrokeBox} from "../core/path-transform.ts";
import {pathInspector} from "./path-inspector.ts";
import {withPathVertex} from "../features/vector-path.ts";
import {contentAppearance,tableStructure} from "./content-appearance.ts";
import {mindTarget,tableTarget,type PropertyTarget} from "./property-target.ts";
import {branchSelection} from "../features/mindmap-branches.ts";
import { selectionProperties } from "./selection-properties.ts";
import {appearanceTargets,canStyleOutline,commonOutline,planOutline} from "../features/selection-appearance.ts";
import {saveWireframeField,wireframeFieldAt,wireframeHeader,wireframeInfo,wireframeText,type WireframeHeader} from "../features/wireframes.ts";
import {bindTouchMenu} from "./touch-menu.ts";
import {imageProperties} from "./image-properties.ts";
import {imageCompanion} from "../session/image-properties.ts";
import {inkProperties} from "./ink-properties.ts";
import {textProperties} from "./text-properties.ts";
import {shapeProperties} from "./shape-properties.ts";
import {boardTimers,timerProperties} from "./workspace-timer.ts";
import {MindSummaryEditor} from "./mind-summary-editor.ts";
import {setSceneLanguage} from "../scene/language.ts";
import {tierPreview,type TierDrag} from "../scene/tier-list.ts";
import {copiedTierImages,readTierImages,tierImageIssue,type TierImage} from "./tier-images.ts";
import {changeTierItems,isTierCard,tierHit,tierDrop,tierRows,tierLayout,moveTierItem,withRanking,type TierAction,type TierCard,type TierSlot} from "../features/tier-list.ts";
import {timerHeading} from "../scene/timer-layout.ts";
import {timerDefaults} from "../core/timer.ts";
import {calendarEditor,calendarProperties} from "./calendar-editor.ts";
import {taskOverlay} from "./task-overlay.ts";
import {flowKey,memberOf} from "../core/task-links.ts";
import {calendarCell,calendarHit,calendarMonth,createCalendar,localDay} from "../features/calendar.ts";
import {calendarDayView} from "../scene/calendar-layout.ts";
import type {CalendarObject} from "../core/calendar.ts";
import {calendarHoliday} from "../features/calendar-holidays.ts";
import {gridTarget} from "../scene/canvas-grid.ts";
import {sectionProperties} from "./section-properties.ts";
import type {MovePlan} from "../session/transform.ts";
import {liteMindLayoutControls,mindProperties} from "./topic-properties.ts";
import {overlapsArea,placeTopicQuickAdd,topicQuickAddAreas} from "./topic-quick-add.ts";
import {connectionMenus} from "./connector-options.ts";
import {connectorProperties} from "./connector-properties.ts";
import {flowLabelProperties} from "./flow-label-properties.ts";
import {nodeAppearance,nodeTypography,objectAlignment} from "./flow-node-properties.ts";
import { attachmentDownloadBox,flowImageBox,flowLabelBox, hitDetail, marqueeHit, mergeBounds, topicPaint, topicLabelBox,topicContentBoxes } from "../scene/board.ts";
import {darkFlowPaint} from "../scene/flow-palette.ts";
import {PointerFeedback,hitOutline,type HoverOutline} from "../renderers/canvas2d/pointer-feedback.ts";
import {textFrame} from "../features/plain-text.ts";
import type { DrawGroup,MarqueeRule,SceneHit } from "../scene/board.ts";
import {buildScene,groupBounds,projectGeometry} from "../scene/board.ts";
import {changeTopicLevel,levelDrop} from "../features/mindmap-levels.ts";
import {pickTimeline} from "../scene/timeline-picks.ts";
import {TimelineFeedback,timelineCursor} from "./timeline-feedback.ts";
import type {TimelineTarget} from "../scene/timeline-picks.ts";
import { SceneProjection, type SceneOverride } from "../scene/projector.ts";
import {SceneMotion} from "../scene/motion.ts";
import { cornerPoint,hitResizeHandle,hitResizeSide,hitRotationHandle,isResizeSide,resizable,rotationHandle } from "../session/resize.ts";
import {isNodeBox,nodeProbe,type NodeFeedback} from "../session/node-handles.ts";
import type { BoxHandle } from "../session/resize.ts";
import {hitTextWidthGrip,textWidthCursor} from "../session/text-width.ts";
import { CanvasView } from "../renderers/canvas2d/canvas.ts";
import { CameraRaster,sharpObjects,zoomLayerPixels } from "../renderers/canvas2d/camera-raster.ts";
import {PhotoPass} from "../renderers/canvas2d/photo-preview.ts";
import { FrameMeter } from "./frame-meter.ts";
import { FrameTrace } from "./frame-trace.ts";
import { FramePace,frameRate } from "./frame-pace.ts";
import {PreviewScheduler} from "./preview-scheduler.ts";
import type { FrameRate } from "./frame-pace.ts";
import { diagramInk,labelSurface,parseTheme,resolveTheme,standaloneInk,THEME_STORAGE_KEY } from "../platform/theme.ts";
import {automaticTextColor} from "../core/text-style.ts";
import {TextFormatBar,standaloneCapabilities,formatSeries} from "./text-format-bar.ts";
import {DesktopProperties,propertyIcon} from "./desktop-properties.ts";
import {mindInspectorFont,restoreMindGroups} from "./mind-inspector.ts";
import {refreshFontPickers,selectionFont} from "./font-picker.ts";
import {applySharedFont,bindDefaultFont,subscribeDefaultFont} from "./default-font.ts";
import {defaultFont,fontChoice} from "../platform/text-metrics.ts";
import {geometryProperties} from "./geometry-properties.ts";
import {componentSelection,type ComponentInspector} from "./component-selection.ts";
import type {FormatChange,FormatGesture,ScreenArea} from "./text-format-bar.ts";
import {placeSelectionCount} from "./selection-count.ts";
import type { WorkspaceTheme } from "../platform/theme.ts";
import {SaveConflictError} from "../platform/store.ts";
import {copyVersion,isSaveSlot,openLocalBoardCopies} from "../platform/local-board-copies.ts";
import type {Copies,CopySlot} from "../platform/local-board-copies.ts";
import {prepareBrowserRecovery} from "../platform/browser-recovery.ts";
import {workspaceVersionKey} from "../platform/workspace-recovery.ts";
import {androidVersionKey,localVersionLibrary,setVersionsEnabled,versionSource,versionsEnabled} from "./version-library.ts";
import {showVersions} from "./version-dialog.ts";
import {listDesktopVersions,readDesktopVersion} from "./desktop-bridge.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {androidLibrary} from "../platform/android-boards.ts";
import type {WorkspaceRecovery} from "../platform/workspace-recovery.ts";
import type {DraftTarget,TextDraft,WorkspaceData} from "../platform/workspace-store.ts";
import { decodeBase64,encodeProject,MAX_PROJECT_CHARS,readProjectNames } from "../platform/project.ts";
import type { ProjectEncoding,ProjectNames,ProjectPackage } from "../platform/project.ts";
import {archiveForOpen,desktopProjectWire,projectDownload,readProjectForOpen,yieldToEditor,writeCheckpoint} from "./project-transfer.ts";
import {archiveHasReferences,isProjectArchive,isProjectArchiveWire,readProjectVersion,readRecoverableJson,type ProjectInput} from "../platform/project-archive.ts";
import {renderBoardThumbnail,withBoardThumbnail} from "./board-thumbnail.ts";
import type {OpenProjectPackage} from "./project-transfer.ts";
import {avoidanceHost} from "../session/avoidance-host.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import { AssetCapacityError,AssetLimitError,AssetVault,checkAssetSize,MAX_BOARD_ASSET_BYTES,MAX_IMAGE_BYTES,MAX_TOTAL_ASSET_BYTES } from "../features/image-assets.ts";
import {attachmentSizeLabel,commitCanvasFiles} from "../features/attachments.ts";
import {commitWeb,isWeb,webSize,type WebDraft,type WebObject} from "../features/web-component.ts";
import {htmlPath} from "../core/web.ts";
import {webLayer} from "./web-layer.ts";
import {webProperties} from "./web-properties.ts";
import {scriptObjects} from "../features/script-objects.ts";
import {openWebSource} from "./web-source.ts";
import {droppedWebData,transferredFiles,webFromDrop,type DroppedEntry,type WebDrop} from "./web-files.ts";
import {previewFormat,projectPreviewButton} from "../features/file-preview.ts";
import {FilePreviews} from "./file-previews.ts";
import {showProjectViewer} from "./project-viewer.ts";
import type {ImportedFile,ImportedReference} from "../features/attachments.ts";
import type {AttachmentObject} from "../core/document.ts";
import {referenceTo} from "../core/attachment-reference.ts";
import type {Patch} from "../core/history.ts";
import {releaseObjectAssets} from "../features/image-assets.ts";
import {attachments,embeddedFile,hasReferences,includeFile,linkedFile,planAttachments,rebaseReferences,safeFilename} from "../features/attachment-references.ts";
import {AttachmentFiles} from "./attachment-files.ts";
import {referenceMode} from "./attachment-mode.ts";
import {attachmentOptions,browserDestination,confirmLargeAssets,missingSource} from "./attachment-output.ts";
import {isTextKey,normalizeBreaks} from "../features/text-layout.ts";
import {TopicTree} from "./topic-tree.ts";
import {canvasGanttEditor,chartCursor} from "./gantt-editor.ts";
import {chartHeight,createBoardGantt,createGantt,initialGanttBox} from "../features/gantt-chart.ts";
import {chartHit} from "../features/gantt-geometry.ts";
import {commitChart,commitGantt,type GanttSource} from "../features/gantt.ts";
import {MindOutlineEditor,type OutlineBody} from "./mind-outline-editor.ts";
import {kindNames as names,layerTitle as title,layerQuery,LayerSearch,LAYER_PAGE_SIZE,layerPageIds,pageOfLayer} from "./layer-search.ts";
import { MAX_LABEL_LENGTH,MAX_TEXT_LENGTH } from "../features/plain-text.ts";
import { clearFlowImage,createText,importFlowImage,importStandalone,importTopicImage,planTextStyle,referencedAssetIds,saveText,setTextStyle } from "../features/standalone.ts";
import type {ImagePlacementSize} from "../features/standalone.ts";
import { decodeBrowserImage, ImageCache, releaseBitmap } from "./image-cache.ts";
import {ImageDamage} from "./image-damage.ts";
import {CanvasAnimations} from "./canvas-animations.ts";
import {LargeAssetImports,PictureImports} from "./picture-imports.ts";
import {StickerTool} from "./sticker-tool.ts";
import type {Sticker} from "./stickers.ts";
import {readSticker,saveStickers} from "../platform/sticker-store.ts";
import {importSticker} from "../features/standalone.ts";
import {nodeEditCamera} from "./node-edit-view.ts";
import { limitTextInput,TextOverlay } from "./text-editor.ts";
import {layoutSelectedFlow} from "../features/flow-layout.ts";
import {DownstreamAction} from "./downstream-action.ts";
import { addDownstream } from "../features/flow-keyboard.ts";
import type {PrototypeShape} from "../features/prototype-shapes.ts";
import { FlowInput,shapeModes } from "../features/flow-input.ts";
import type { ConnectionDrop, FlowMode } from "../features/flow-input.ts";
import {isBasicShape,type DropNode} from "../features/flow.ts";
import { addWaypoint, createFlowNode, deleteBoardSelection, deleteFlowSelection, detachConnectorEnd, removedEndpointPatches, removeWaypoint, setWaypoint, styleConnector, setFlowNodeLabel, withFlowNodeLabel } from "../features/flow.ts";
import { MindMapInput } from "../features/mindmap-input.ts";
import { deleteTopic,finishSchedule,finishTimelineDraft,finishTopicDraft,foldTopic,getMap,importTopicOutline,importTopicRows,newMindDraft,parentIndex,parseTopicOutline,reorderTopic,setTopicCompletion,topicDraft,withTopicInput } from "../features/mindmap.ts";
import type { TopicDraft,TopicRelation,TopicRef } from "../features/mindmap.ts";
import {timelineDraft,withBranchOption,withMindStructureOption,withBranchLayout,withMindStyle} from "../features/mindmap.ts";
import {convertMarkdownToMindMap,convertMindMapToMarkdown} from "../features/mindmap-conversion.ts";
import {mindMapMarkdown} from "../features/mindmap-markdown.ts";
import {topicCompletionAction} from "../features/mindmap-completion.ts";
import {deleteElementNotes,elementNoteTarget,saveElementNote} from "../features/element-notes.ts";
import type {ElementNoteRef} from "../features/element-notes.ts";
import {boardNoteEntries,noteEntry,noteToolState} from "./element-note-view.ts";
import type {NoteAction} from "./element-note-view.ts";
import {ElementNoteBubbles,noteAnchor,noteEditorPosition,noteOverlapsMindBranches} from "./element-note-bubbles.ts";
import { hitTopicFold,layoutGroups,layoutMap,topicBox,topicStructureView,topicTier } from "../features/mindmap-layout.ts";
import { demo,demoTitle } from "./demo.ts";
import {createBookSwapPractice,practiceParent,welcomeHiddenKey,welcomeSeen,welcomeSeenKey} from "./book-swap-practice.ts";
import { attachBridge, watchInspector } from "./cli-bridge.ts";
import {attachDesktopBridge,bindDesktopProject,cancelDesktopQuit,checkpointDesktop,closeDesktopProject,desktopProjectPreferences,desktopProjectUpdate,isNewNativeWindow,listDesktopDrafts,listTrashedNotes,moveDesktopNote,migrateDesktopHistory,newDesktopProject,openMacProject,printMacDocument,publishDesktopBoard,syncMacMenu,openDesktopFile,openDesktopMindMap,readDesktopDraft,readDesktopProjectData,saveDesktopExport,saveDesktopProject,setDesktopTheme,showDesktopOpeningProject,usesNativeWorkspace,usesWindowsProjectFiles} from "./desktop-bridge.ts";
import {copyDesktopImage,desktopAlwaysOnTop,desktopMaximized,isPracticeWindow,minimizeDesktopWindow,openNativeStickyLink,setDesktopAlwaysOnTop,toggleDesktopMaximized} from "./desktop-bridge.ts";
import {alternateCopyButtons,type DesktopFilePage} from "./react/workspace-ui.ts";
import type {DesktopOpen,DesktopPreferenceChange,DesktopProjectPreferences,DesktopRecovery,DesktopSavedProject,DesktopSaveMode} from "./desktop-bridge.ts";
import {acceptAndroidDocument,androidDocumentChanged,androidDocumentStatus,probeAndroidDocument,readAndroidDocument,
  recoveredAndroidBackup,releaseAndroidDocument,saveAndroidFile,type AndroidOpen} from "./android-files.ts";
import {AndroidDocument,validDigest,type AndroidOrigin,type DocumentAccess} from "../platform/android-document.ts";
import {isMacApp,readNativeClipboard,saveMacFile,writeNativeClipboard,writeNativeText} from "./native-clipboard.ts";
import {abortOnEither} from "../platform/abort-signal.ts";
import type {MindMapExportFormat} from "./mindmap-export.ts";
import {DESKTOP_INTERVAL_SETTING,needsClearConfirmation,noteName,saveInterval,DESKTOP_CLOSE_SETTING,DesktopAutosave,desktopFileStem,desktopNamingNode,untitledClose} from "./desktop-autosave.ts";
import {watchDesktopProject} from "./desktop-project-watch.ts";
import {prepareDesktopClose} from "./desktop-close.ts";
import {startSoftwareUpdate} from "./desktop-software-update.ts";
import {createCanvasTools} from "./canvas-tool-host.ts";
import {renderAppSheet} from "./app-snapshot.ts";
import type {CanvasToolPayload} from "../platform/canvas-tools.ts";
import {captureView,checkDesktopDisplay,preference,rememberDesktop,restoreDesktop,restoredView,restoreFields,sameView,setPreference,viewCamera} from "./desktop-placement.ts";
import {fitCanvas} from "./canvas-fit.ts";
import type {CanvasControl,CanvasInsets,CanvasViewport} from "./canvas-fit.ts";
import {exposeCanvasTools} from "./canvas-webmcp.ts";
import {requestPassword,securityMenu} from "./board-security.ts";
import {isEncryptedWindow,unlockDesktopCopy} from "./desktop-bridge.ts";
import {isEncryptedProject,ENCRYPTED_OVERHEAD} from "../platform/project-format.ts";
import {createLiveCommands} from "../platform/live-commands.ts";
import {reject,planBoardOperations} from "../features/board-commands.ts";
import type { BlockReason } from "../platform/live-commands.ts";

import {flushSync} from "react-dom";
import {bindPropertyForm,propertyWidget} from "./property-view.ts";
import {createViewportFrameRequest,observeViewportSize,observeViewportVisibility} from "./viewport-lifecycle.ts";
import {chooseRecovery as chooseDialog} from "./recovery-dialog.ts";
import {BoardDownloads} from "./board-downloads.ts";
import {boardPngFrame} from "../features/png-layout.ts";
import {exportPng,type PngSource} from "./png-export.ts";
import {inRegion} from "./print-artwork.ts";
import {selectionScene} from "../scene/selection.ts";
import {copySelectionImage,scenePng,selectionSvg} from "./selection-image.ts";
import {copyThroughEvent,SelectionClipboard} from "./selection-clipboard.ts";
import type {WorkspaceUI,LayerEntry,MenuEntry} from "./react/workspace-ui.ts";
import type {CanvasViewportElements} from "./react/CanvasViewport.tsx";

import type {WorkspaceSource} from "./workspace-source.ts";

declare const __DESKTOP_SHARING__:boolean;
declare const __DESKTOP_LAYOUT__:boolean;
type GroupAction="group"|"ungroup"|"enter"|"leave";
const copyLabels=localized(()=>({references:tr("附件引用副本"),summaries:tr("脑图概要副本"),timer:tr("计时器副本"),gantt:tr("任务画板副本"),holidays:tr("日期标注副本"),calendar:tr("日历副本"),scripted:tr("脚本与表格映射副本"),interactions:tr("联动副本"),objects:tr("分组与锁定副本"),section:tr("区域框副本"),table:tr("表格副本"),group:tr("流程组副本"),curve:tr("曲线副本"),path:tr("路径副本"),ink:tr("手写副本"),protected:tr("当前副本"),indexed:tr("旧主副本"),fallback:tr("旧备用")}));
const groupLabels:Record<GroupAction,string>=localized(()=>({group:tr("创建分组"),ungroup:tr("取消分组"),enter:tr("编辑分组"),leave:tr("退出隔离")}));
const selectionCommands=localized(()=>({...groupLabels,lock:tr("锁定所选对象"),unlock:tr("解锁所选对象")}));

export function startEditor(hosts:CanvasViewportElements,ui:WorkspaceUI,source:WorkspaceSource){
const root=hosts.viewport.closest<HTMLElement>("#workspace")!.parentElement!;
const lifetime=new AbortController();
if(!ui.webGuest)bindDefaultFont(lifetime.signal);
else guardWebGuest(lifetime.signal,ui.shortcuts.read);
root.style.setProperty("--component-font",fontChoice().stack);
type NativeEvents=HTMLElementEventMap&WindowEventMap&DocumentEventMap&{pointerrawupdate:PointerEvent;"mgcanvas-open-request":Event;"mgcanvas-close-request":Event;"mgcanvas-quit-request":Event;"mgcanvas-update-abort":CustomEvent<string>;"mgcanvas-session-ending":Event;"mgcanvas-menu":CustomEvent<string>;"mgcanvas-project-settings-changed":Event};
function listen<K extends keyof NativeEvents>(target:EventTarget|undefined|null,type:K,callback:(event:NativeEvents[K])=>void,options:boolean|AddEventListenerOptions={}){
  if(!target)return;
  const opts=typeof options==="boolean"?{capture:options}:options;
  target.addEventListener(type,callback as EventListener,{...opts,signal:opts.signal?abortOnEither(opts.signal,lifetime.signal):lifetime.signal});
}
let mounted=false;
// A discrete edit may immediately measure or focus the new React children.
const present=(fn:()=>void)=>{if(mounted)flushSync(fn);else fn();};
const cleanups:Array<()=>void>=[];
const required = <T extends HTMLElement>(id:string):T => {
  const el = root.querySelector("#"+id);
  if (!el) throw new Error("missing app element "+id);
  return el as T;
};
const {canvas,viewport}=hosts;
const workspaceRoot=required("workspace");
const lite=ui.lite;
const proHint=()=>clipboardStatus(tr("请切换到专业模式创建此类内容。"),true);
let zen=false,zenProperties=false;
let layoutController:ReturnType<typeof desktopLayoutController>|undefined;
let layoutContext:unknown[]=[];
const headerPopovers=root.querySelectorAll<HTMLElement>(".header-popover");
const desktopMenus=Array.from(root.querySelectorAll<HTMLDetailsElement>("[data-desktop-menu]"));
const tableOptions=required("table-options");
const mainDock=required("main-tools"),creationTools=required("creation-tools"),creationToggle=required("toggle-creation");
const phoneView=ui.phoneView;
const touchLayout=window.matchMedia("(any-pointer:coarse)");
const compactProperties=window.matchMedia("(max-width: 760px), (max-height: 520px)");
const topToolSelector=".windows-workspace :is(#mind-tools,#ink-tools,#path-tools)";
const bottomSelector=".tool-strip:not("+topToolSelector+"),[data-canvas-bottom]:not([data-layout-id])";
const topSelector="[data-canvas-top]:not([data-layout-id]),"+topToolSelector+",.windows-workspace #mind-workbench";
let bottomControls=root.querySelectorAll<HTMLElement>(bottomSelector);
let topControls=root.querySelectorAll<HTMLElement>(topSelector);
const phoneSafeArea=root.querySelector<HTMLElement>("#phone-canvas-safe-area");
const layers=root.querySelector<HTMLElement>("#layers");
const inspector=required("inspector"),propertyContent=inspector.querySelector<HTMLElement>("[data-property-content]")!;
const notesDialog=required<HTMLDialogElement>("element-notes");
const noteEditor=required("element-note-editor");
const desktopFileCenter=root.querySelector<HTMLDialogElement>("#desktop-file-center");
const mindPanel=required("mind-quick-panel"),mindPanelFields=required("mind-panel-fields");
const quickAddGroup=required("topic-quick-add");
const quickAddRelations=["child","child-left","sibling-before","sibling"] as const;
const quickAddButtons={
  child:required<HTMLButtonElement>("topic-quick-child"),
  "child-left":required<HTMLButtonElement>("topic-quick-child-left"),
  "sibling-before":required<HTMLButtonElement>("topic-quick-sibling-before"),
  sibling:required<HTMLButtonElement>("topic-quick-sibling"),
};
let quickAddTarget:(TopicRef&{directed?:boolean})|undefined;
const ganttDialog=required<HTMLDialogElement>("mind-gantt-dialog");
const timelineDialog=required<HTMLDialogElement>("mind-timeline-dialog");
const compactMindPanel=window.matchMedia("(max-width: 880px)");
let mindPanelAvailable=false,selectionToolsPaused=false,compactTextEditing=false;
let componentOwned=false,componentInspector:ComponentInspector|undefined;
const mindPanelPreference:{canvas?:boolean;outline?:boolean}={};
const desktopFileKeys=new Set(["project-new","desktop-open","desktop-save-as","window-close"]);
const shortcuts=ui.shortcuts.read;
const shortcutLabel=(id:string)=>shortcuts().label(id);
function keyHint(id:string,suffix:string){
  const label=shortcutLabel(id);
  return label?" · "+label+" "+suffix:"";
}
if(!ui.webGuest)listen(window,"storage",event=>{
  if(event.key!==shortcutStorageKey&&event.key!==null)return;
  const previous=shortcuts();
  ui.shortcuts.set(new Shortcuts(previous.platform,previous.apple,event.newValue));
});
const segmentPicker=required<HTMLInputElement>("path-segment");
const {bridgePage,embeddedProject,portable,webJoin,obsidian,nativeWorkspace,windows,android,desktopShell,
  panelUI,propertyPanel,mac,desktopFiles,nativeWrite,newNativeWindow}=setupWorkspaceHost();
let original:AndroidDocument|undefined;
let desktop=desktopShell&&!ui.phone.read();
let desktopProperties=desktop?propertyPanel:undefined;
let propertyHost=desktop?mindPanelFields:inspector;
let localPlace=android?tr("此设备"):tr("此浏览器");
let viewportPaused=false;

function setupWorkspaceHost(){
  const bridgePage=source.kind==="cli";
  const embeddedProject=source.kind==="local"?source.embeddedProject:undefined;
  const portable=source.kind==="local"?source.portable:undefined;
  const webJoin=source.kind==="local"?source.webJoin:undefined;
  const obsidian=portable?.obsidian;
  const nativeWorkspace=usesNativeWorkspace(source);
  // The single-file editor shares Windows controls, never its filesystem or window bridge.
  const windows=nativeWorkspace&&usesWindowsProjectFiles();
  const android=ui.android;
  const desktopShell=!!desktopFileCenter;
  const panelUI=__DESKTOP_LAYOUT__&&ui.desktop?desktopPanelSession(workspaceRoot,lifetime.signal):undefined;
  const propertyPanel=desktopShell?new DesktopProperties(required("desktop-property-scopes"),mindPanelFields,required("property-geometry-slot")):undefined;
  const mac=nativeWorkspace&&isMacApp();
  const desktopFiles=windows||mac;
  const nativeWrite=android||mac?writeNativeClipboard:undefined;
  const newNativeWindow=nativeWorkspace&&isNewNativeWindow();
  return {bridgePage,embeddedProject,portable,webJoin,obsidian,nativeWorkspace,windows,android,desktopShell,
    panelUI,propertyPanel,mac,desktopFiles,nativeWrite,newNativeWindow};
}
function emptyBoard():BoardDocument{
  const untitledBoardId=allocateId("board");
  return {schemaVersion:1,id:untitledBoardId,theme:"paper",assets:{},objects:{},order:[]};
}
let practice=desktopFiles&&isPracticeWindow()?createBookSwapPractice():undefined;
const practiceTarget=root.querySelector<HTMLElement>("#practice-target");
let centerPracticeOnOpen=Boolean(practice);
let practiceCamera:Camera|undefined;
const startingBoard=initialBoard();
function initialBoard(){
  const standalone=embeddedProject!==undefined||!!document.querySelector("script[data-mgcanvas-editor]");
  const startingBoard=practice?.document??(desktopFiles||standalone||newNativeWindow||android||webJoin||lite()&&!bridgePage?emptyBoard():demo);
  ui.patch("project-new",{hidden:bridgePage||!!portable});
  ui.patch("file-recovery",{hidden:desktopFiles||!!portable||!!webJoin});
  for(const id of ["desktop-open","desktop-save-as","desktop-legacy-open"])ui.patch(id,{hidden:!desktopFiles});
  if(obsidian)ui.patch("project-open",{hidden:true});
  else if(portable||android)ui.patch("desktop-save-as",{hidden:false});
  return startingBoard;
}
function syncImportLabel(){if(desktopFiles)ui.patch("project-open",{caption:tr("导入为副本…"),title:tr("导入为未命名画板"), "aria-label":tr("导入为副本")});}
syncImportLabel();
let liveCommands: Awaited<ReturnType<typeof attachBridge>>|undefined;
function assetPaintChanged(){cameraRaster.clear();clearInteractionRaster();priorPaint=undefined;invalidate();}
const externalFiles=new AttachmentFiles(desktopFiles,()=>editor.doc,keys=>{
  filesOnCanvas.refreshReferences(keys);
  for(const label of root.querySelectorAll<HTMLElement>("[data-file-source]")){
    const item=editor.doc.objects[label.dataset.fileSource!];
    if(item?.kind==="attachment"&&item.reference)label.textContent=sourceLabel(item);
  }
},lifetime.signal);
const filesOnCanvas=new FilePreviews(assetPaintChanged,externalFiles);
const cameraRaster=new CameraRaster("camera",filesOnCanvas.frame);
const view = new CanvasView(canvas,{interactive:true,cardPlaceholders:cardHints,overviewDetail:true,
  fileFrame:filesOnCanvas.frame,cardTiles:cameraRaster.cards});
const pointerFeedback=new PointerFeedback(hosts.feedback);
const timelineFeedback=new TimelineFeedback(required("timeline-preview"));
const motion=new SceneMotion();
const zoomMotion=new SmoothZoom();
let smoothZoom=false;
bindCanvasSwitch(ui,lifetime.signal,"smooth-zoom",enabled=>{
  smoothZoom=enabled;
  if(!enabled&&zoomMotion.active)editor.setCamera(zoomMotion.finish(editor.camera));
});
bindMotionPreference(lifetime.signal,{
  root:workspaceRoot,preview:obsidian?.preview,
  bind:update=>bindCanvasSwitch(ui,lifetime.signal,"reduce-motion",update),
  changed(reduced){
    ui.preferences.changed();
    animations.setAutoplay(!reduced);
    if(!reduced)return;
    laser.clearReleased();
    if(zoomMotion.active)editor.setCamera(zoomMotion.finish(editor.camera));
    if(motion.active||motion.topics.animatingHint||avoidance?.animating){
      motion.clear();scenePatchDirty=true;invalidate();
    }
  },
});
const editor:EditorSession = new EditorSession(startingBoard,{ offset:{ x:0,y:0 },zoom:1 },prepareObjectDrag,
  (id,camera)=>projector.prepareResize(id,visibleWorld(camera),camera.zoom));
let projectNames:ProjectNames=practice?{title:"换书日练习"}:{};
let projectEncoding:ProjectEncoding="legacy";
let desktopFileId:string|undefined;
let embedding:ReturnType<typeof desktopEmbed>|undefined;
let pins:ReturnType<typeof desktopPins>|undefined,pinPicker:ReturnType<typeof desktopPinPicker>|undefined;
let desktopEncrypted=false,securityBusy=false;
let archiveBase:Blob|undefined;
let lastArchiveExport:{doc:BoardDocument;vault:AssetVault;assetRevision:number;key:string;downloadKey:string}|undefined;
let rescueMarkers:ReturnType<typeof markRescuedBoard>|undefined;
cleanups.push(()=>rescueMarkers?.dispose());
const versionLibrary=openVersionLibrary();
function openVersionLibrary(){
  const versionLibrary=windows||bridgePage||webJoin||portable?undefined:
    localVersionLibrary(()=>!desktopEncrypted&&!ui.shareButton.read().active,versionFailure);
  return versionLibrary;
}
function versionFailure(){
  warnVersion(tr("未能写入应用历史，请检查存储空间并另存副本。"));
}
function rememberArchive(archive?:Blob){
  if(!archive)return;
  lastArchiveExport=undefined;
  archiveBase=archive;
  const warning=(archive as Blob&{historyWarning?:string}).historyWarning;
  if(warning)warnVersion(warning);
}
const privateStart=desktopFiles&&isEncryptedWindow();
// Practice boards and joined copies ask for a path on the first save.
let chooseFirstPath=Boolean(practice);
let desktopAutoNamed=false,desktopAutomaticName:string|undefined;
const workbenchTitle=document.title;
let announceBoard:(()=>void)|undefined;
function updateProjectHeading(){
  announceBoard?.();
  const stem=projectNames.fileName?.replace(/\.(mgcanvas|json)$/i,"").trim();
  const fallback=editor.doc.id===demo.id?demoTitle:tr("未命名");
  const name=(desktopAutoNamed&&stem)||projectNames.title||stem||fallback;
  ui.patch("project-title",{caption:name,title:name});
  const fileLabel=desktopFileId&&stem||name;
  if(desktop)ui.patch("desktop-rename",{caption:fileLabel});
  document.title=(desktopEncrypted?tr("已加密")+" · ":"")+fileLabel+" · "+workbenchTitle;
}
updateProjectHeading();
const currentBoardTitle=()=>ui.control("project-title").read().caption||editor.doc.id;
const flow = new FlowInput(editor,targetAt,flowCandidates,id=>motion.topics.liveRows(id));
let menuDrop:ConnectionDrop|undefined;
const mind = new MindMapInput(editor,targetAt,placeMindMap,topicAppearanceMap,id=>motion.topics.liveRows(id));
mind.onReturn=drag=>{
  if(!motionAllowed()||viewportPaused)return;
  const map=drag.source.map;
  motion.topics.transition(map,map,performance.now(),drag);
  scenePatchDirty=true;
};
let creationLayout:typeof MIND_LAYOUTS[number]=DEFAULT_MIND_LAYOUT,useMindExample=false;
const creationMenu=required("mind-create-menu");
editor.onMarqueeCommit=()=>mind.reset();
const ink=new InkInput();
if(!ui.webGuest)listen(window,"storage",event=>{
  if(event.key===pressureStorageKey||event.key===null)ui.inkPressure.set(parsePressureSettings(event.newValue));
  if(event.key===latexStorageKey||event.key===null)ui.latex.set(parseLatexSettings(event.newValue));
  if(!ui.desktop&&(event.key===dockStorageKey||event.key===null))ui.dockPreferences.set(parseDockPreferences(event.newValue,ui.android));
});
const paths=new PathInput(editor);
let inkArmed=false,fingerInk=false,inkGeneration:symbol|undefined;
const inkTools=inkToolbar(ui,focusCanvas=>{updateChrome();if(focusCanvas)canvas.focus({preventScroll:true});});
const eraserRing=required("ink-eraser-ring"),laserDot=required("ink-laser-dot"),laser=new LaserPointer(viewport);
cleanups.push(()=>laser.clear());
let inkHover:Point|undefined;
const erasedInk=new Map<Id,BoardObject>();
let mindDraft:TopicDraft|undefined;
let committingTopic:MindMap|undefined;
const cameraResolution=new CameraResolution();
const motionCost=new MotionCost();
let width=0,height=0,ratio=1,displayRatio=1;
let boardFind:ReturnType<typeof boardSearch>|undefined;
let fitPending=true,pendingView:ProjectNames["view"],openingView:ProjectNames["view"];
type WorkspacePanel="layers";
const compactPanels=window.matchMedia?.("(max-width: 760px)");
let panel:WorkspacePanel|undefined;
let saving=0,importing=0,reopening=false,textArmed=false,choosingDesktopFile=false;
let pictureQueueMessage=tr("图片导入队列已满。请稍后重试。");
let pictureBackpressure=false;
const pictureImports=new PictureImports(()=>reopening,()=>{
  if(pictureBackpressure&&!pictureImports.busy){
    pictureBackpressure=false;
    savedHint=pictureQueueMessage;
  }
  updateStatus();
});
const importsBusy=()=>Boolean(importing||pictureImports.busy);
type TableTool="tier"|"todo"|"table"|"task-gantt"|"gantt"|"calendar"|"timer";
let tableTool:TableTool|undefined;
let sectionArmed=false;
let cardArmed:CardKind|undefined;
let textPointer:{ id:number; type:string; start:Point; current:Point; moved?:boolean }|undefined;
type NoteDrag={item:CalendarObject;day:string;index:number;key?:string;dragging:boolean;target?:string};
type CellDrag={id:Id;anchor:CellAddress;dragging:boolean};
let nodeTap:{id:number;start:Point;note?:NoteDrag;tier?:TierDrag;cells?:CellDrag;fixed?:boolean;beginDrag?:()=>void;finish:(release:PointerEvent)=>void}|undefined;
let expandedBadge:{at:Point;time:number}|undefined;
function repeatBadgeTap(p:Point,time:number){
  return expandedBadge&&time-expandedBadge.time<500&&Math.hypot(p.x-expandedBadge.at.x,p.y-expandedBadge.at.y)<5;
}
let vault=new AssetVault();
function largeImportsForBoard(){
  return new LargeAssetImports(vault,async(reason,signal)=>{
    const confirmed=await confirmLargeAssets(reason,signal);
    if(confirmed&&!signal.aborted)projectNames={...projectNames,largeAssets:true};
    return confirmed;
  });
}
let largeImports=largeImportsForBoard();
const pictureGrips=createPictureGrips({viewport,canvas,signal:lifetime.signal,source:id=>{
  const src=vault.get(id);
  return src&&isImageAsset(src.meta)?new Blob([src.bytes.slice()],{type:src.meta.mime}):undefined;
},resize:(target,size)=>editPicture(target,false,size)});
const webPages=createWebLayer();
function createWebLayer(){
  const webPages=webLayer(editor,viewport,canvas,()=>vault,lifetime.signal,showCanvasNotice,invalidate,()=>openMindPanel(),
    nativeWorkspace||android&&"__TAURI_INTERNALS__" in window?
      location.protocol==="tauri:"?"mgweb://localhost/":location.protocol+"//mgweb.localhost/":undefined);
  return webPages;
}
function putWeb(draft:WebDraft,target:Point|WebObject,expected:symbol,display:"reload"|"preview"="reload"){
  if(reopening||closingDesktop||lifetime.signal.aborted||editor.generation!==expected)return false;
  const item=commitWeb(editor,vault,draft,target,expected);
  webPages.show(item,display);
  if(!("id" in target)||draft.kind==="project"&&!draft.entry)openMindPanel();
  return true;
}
function placeWeb(at?:Point){
  if(reopening||closingDesktop||editor.busy)return;
  activateSelectionTool();
  const center=screenToWorld({x:unobstructedCenter(),y:height/2},editor.camera);
  putWeb({kind:"empty"},at??{x:center.x-webSize.width/2,y:center.y-webSize.height/2},editor.generation);
}
const taskLinks=taskOverlay(editor,viewport,canvas,lifetime.signal,(message,bad)=>bad?clipboardStatus(message,true):showCanvasNotice(message),ref=>{
  const o=editor.doc.objects[ref.id];
  if(!o||editor.isHidden(o.id))return;
  activateSelectionTool();
  if(o.kind==="mindmap")mind.focus(o.id,ref.key,true);
  else editor.select(o.id);
  const day=o.kind==="calendar"?memberOf(o,ref.key)?.date:undefined;
  if(o.kind==="calendar"&&day&&!day.startsWith(o.month))editor.commitEdit({label:"查看绑定日程",
    patches:[{op:"putObject",value:calendarMonth(o,day.slice(0,7))}]},editor.generation);
  const bounds=o.kind==="mindmap"?topicBox(mind.displayMap(o),ref.key)?.box:taskLinks.rect(ref);
  if(bounds)revealCanvasBox(bounds);
  updateChrome();invalidate();
  const current=editor.doc.objects[ref.id];
  if(day&&current?.kind==="calendar"&&day.startsWith(current.month))dayEditor.locateTask(current,day,ref.key);
},()=>{hoverPoint=undefined;updateChrome();invalidate();},map=>mind.displayMap(map),
  point=>editor.doc.order.length<=64||editor.editingGroup||motion.topics.active||mind.revealed||interactionMask?
    editor.doc.order:flowCandidates({min:point,max:point}));
const dayEditor=calendarEditor(editor,required("calendar-editor"),canvas,lifetime.signal,
  ()=>{if(desktopFiles)desktopEdited();else recovery?.changed();updateStatus();},
  ()=>{updateStatus();if(desktop)syncEditingTarget();invalidate();},(event,id)=>{
    const item=editor.doc.objects[id],p=local(event);
    if(item?.kind==="calendar"&&targetAt(p)===id)return calendarHit(item,screenToWorld(p,editor.camera))?.day;
  },taskLinks.inspector,()=>desktop&&!mindPanel.hidden&&mindPanel.getClientRects().length?required("property-day-slot"):undefined,
  clear=>{
    if(!propertyPress)return false;
    propertyPress.clearDay=clear;return true;
  });
const textOverlay=new TextOverlay(viewport,copyCode,placeOverlay,{
  open:url=>obsidian&&!stickyLinkHref(url)?obsidian.followMarkdown(url):void activateStickyLink(url,true),wiki:obsidian?.follow,
  blob:id=>{
    const file=vault.get(id);
    if(file)return new Blob([blobBytes(file.bytes)],{type:file.meta.mime});
  },
  download:media=>void downloadResource(media),insert:insertDocumentFiles
});
const activeDraft=()=>dayEditor.recoverable??textOverlay.recoverable;
const localDraft=()=>dayEditor.localDraft??textOverlay.localDraft;
const soundPlayer=bindSounds(ui,lifetime.signal);
const sounds=editorSounds(soundPlayer,()=>mounted&&!reopening&&!lifetime.signal.aborted);
textOverlay.onEditing=(phase,target)=>{
  if(phase!=="start")sounds.cue(phase);
  else if(target?.kind==="child"||target?.kind==="sibling")sounds.cue(target.kind);
  else sounds.cue(target?.kind==="map"?"place":"edit");
};
bindFieldSounds(lifetime.signal,sounds.cue);
const calculatorSelection=new CalculatorSelection(viewport,item=>{
  if(editor.doc.objects[item.id]!==item||editor.selection!==item.id||!canvasCodeCopiesActive())return;
  startCard(item);
  textOverlay.card?.calculator?.rename();
},copyCode);
const jsonEditable=(id:Id)=>!editor.isLocked(id)&&!editor.groupAt(id)&&editor.isInEditingScope(id)&&!editor.isHidden(id);
const canvasCodeCopies=new CanvasCodeCopies(viewport,source=>canvasCodeCopiesActive()?copyCode(source):Promise.resolve(false),
  jsonEditable,(id,label,bodyStart,action)=>{
    const item=editor.doc.objects[id];
    if(!canvasCodeCopiesActive()||!jsonEditable(id)||!isCard(item)||item.label!==label)return;
    const value=changeJsonView(item,bodyStart,action);
    if(value)editor.commitEdit({label:tr("切换 JSON 视图"),patches:[{op:"putObject",value}]},editor.generation,[id]);
    canvas.focus({preventScroll:true});
  });
const elementNoteBubbles=new ElementNoteBubbles(viewport,{
  shortcuts,
  open:openElementNotes,
  editable:({objectId})=>!editor.isLocked(objectId)&&!editor.isHidden(objectId),
  remove:notes=>!lockControlsBusy()&&deleteElementNotes(editor,notes,editor.generation),
  focusCanvas:()=>canvas.focus({preventScroll:true}),
});
let desktopSavedCount=0,desktopPublished:Blob|undefined,clearDialogActive=false;
let protectClearedBoard=true,includeBoardHistory=true;
const archiveParent=()=>includeBoardHistory?archiveBase:undefined;
const protectingEmpty=()=>protectClearedBoard&&!!desktopFileId&&needsClearConfirmation(desktopSavedCount,editor.doc.order.length);
const localNote=()=>!desktopFileId&&!chooseFirstPath&&closeMode==="local";
let desktopDraftId=allocateId("draft-note"),desktopChanged=false,desktopImported=false,closingDesktop=false,desktopClosePending=false;
let closeMode=untitledClose(undefined),desktopSaveError:string|undefined,desktopRenameHint:string|undefined;
let desktopDiskState:"changed"|"invalid"|"unavailable"|"deleted"|undefined,rejectedDesktopRevision:string|undefined;
const deletedProjectDialog=desktopFiles?required<HTMLDialogElement>("desktop-project-deleted"):undefined;
function resetDesktopDiskState(){
  desktopDiskState=undefined;rejectedDesktopRevision=undefined;
  deletedProjectDialog?.close("cancel");
}
let desktopNamingId:Id|undefined,desktopConfirmedNode:Id|undefined;
let desktopLabelDraft:HTMLInputElement|HTMLTextAreaElement|undefined;
const desktopAutosave=desktopFiles?new DesktopAutosave(writeDesktopCheckpoint,
  ()=>Boolean(saving||reopening||closingDesktop||securityBusy),updateStatus,publishDesktopCheckpoint):undefined;
// Do not create a watcher until both the saved preference and a file are known.
let watchProject:ReturnType<typeof watchDesktopProject>|undefined;
let watchExternalChanges=false;
function setProjectWatch(enabled:boolean){
  watchExternalChanges=enabled;
  ui.patch("desktop-watch-external",{"aria-checked":enabled,disabled:false});
  syncProjectWatch();
  if(!enabled&&desktopDiskState){
    resetDesktopDiskState();
    updateStatus();
  }
}
function syncProjectWatch(){
  if(!watchExternalChanges||!desktopFileId){watchProject?.(undefined);return;}
  watchProject??=watchDesktopProject(lifetime.signal,refreshDesktopProject,
    fileId=>desktopProjectUpdate(fileId,{kind:"wait"}));
  watchProject(desktopFileId,viewportPaused);
}
function setDesktopFileId(fileId:string|undefined){
  desktopFileId=fileId;
  pins?.bind(fileId,desktopEncrypted);
  syncProjectWatch();
}
function desktopEdited(){if(desktopAutosave){desktopChanged=true;desktopAutosave.changed();}}
const hasUnsavedDesktopContent=()=>editor.dirty||Boolean(activeDraft())||!!timers&&(desktopChanged||timers.advancing());
const stickyPalette=required("sticky-palette");
const placement=new PlacementPreview(required("placement-preview"),ui,()=>canvas.focus({preventScroll:true}));
const stickers=new StickerTool({view:ui.stickers,viewport,canvas,zoom:()=>editor.camera.zoom,opacity:()=>placement.opacity,
  refresh:cancelPointer=>{if(cancelPointer)textPointer=undefined;updateChrome();invalidate();},
  prepare:()=>{
    if(lockControlsBusy()||textOverlay.active||closingDesktop||space||outlineEditor.active)return false;
    if(!wholePathMode()||multiSelect)activateSelectionTool();
    return true;
  },
  submit:(item,point)=>{
    if(lockControlsBusy()||textOverlay.active||closingDesktop||space)return false;
    return importPicture(item,{kind:"standalone",at:screenToWorld(point,editor.camera)});
  },
});
lifetime.signal.addEventListener("abort",()=>stickers.reset(),{once:true});
let recovery:WorkspaceRecovery|undefined;
const formatBar=new TextFormatBar(viewport,inspector,redo=>{
  if(textOverlay.card){textOverlay.card.history(redo);return true;}
  if(textOverlay.active||editor.busy||reopening)return false;
  changeHistory(redo);placeOverlay();return true;
},shortcuts);
formatBar.bindEditor(editor);
function syncFormatBarMode(){
  const properties=desktopProperties;
  formatBar.showPropertySection=lite()||!properties?undefined:key=>properties.show(key)&&openMindPanel();
  formatBar.root.style.removeProperty("left");
  formatBar.root.style.removeProperty("top");
  formatBar.root.style.removeProperty("max-width");
}
syncFormatBarMode();
const selectionBadge=required("selection-count"),selectionActions=required("selection-actions");
const selectionObstacles=[formatBar.root,inspector,...["format-options","flow-help","main-tools","layers-panel"].map(id=>root.querySelector<HTMLElement>("#"+id))];
listen(formatBar.root,"click",()=>{if(quickAddTarget||!selectionBadge.hidden)invalidate();});
const chartEditor=canvasGanttEditor(editor,ui,canvas,required<HTMLInputElement>("gantt-cell-editor"),lifetime.signal,
  openGantt,message=>clipboardStatus(message,true),()=>void save(),selectGanttRow);
const tables=new CanvasTables(editor,textOverlay,canvas,viewport,()=>{if(tables.table)updateSelectionControls();updateChrome();invalidate();},clipboardStatus,nativeWrite,desktop);
const ganttSelection=new GanttSelection(editor);
function selectGanttRow(id:string,taskId:string){
  if(!desktop)return;
  ganttSelection.pick(id,taskId);updateSelectionControls();updateChrome();invalidate();
}
formatBar.register(()=>{
  const table=tables.table;
  if(multiSelect||!table||reopening||editor.isLocked(table.id)||(!tables.editing&&!wholePathMode())||editor.draggingCopies&&editor.preview){
    tables.hide();return;
  }
  const preview=editor.preview?.objects.get(table.id);
  return tables.place(preview?.kind==="table"?preview:table,{left:unobstructedLeft(),top:0,right:unobstructedWidth(),bottom:height},activeTheme);
});
let textFormatDraft:TextObject|undefined;
const creation=bindCreationPreferences(ui,editor,lifetime.signal,()=>tables.range?.focus,(styles,previous)=>{
  placement.setDefaults(styles);
  inkTools.setDefaults(styles,previous);
});
formatBar.register(()=>{
  const editing=textOverlay.card,id=editor.selection;
  const item=editing?.item??(id&&editor.selectedIds.length===1?(editor.preview?.objects.get(id)??editor.doc.objects[id]):undefined);
  if(!isCard(item)||item.content.kind==="tier"||item.content.kind==="calculator"||item.content.kind==="todo"||reopening||editor.isHidden(item.id)||editor.isLocked(item.id)||!editing&&(!wholePathMode()||editor.draggingCopies))return;
  const box=boxBounds(item),a=worldToScreen(box.min,editor.camera),b=worldToScreen(box.max,editor.camera);
  const style=item.content,generation=editor.generation;
  const top=editing?a.y:Math.min(a.y,rotationHandle(item,editor.camera).knob.y-5);
  return {anchor:{left:a.x,top,right:b.x,bottom:b.y},target:{id:item.id,layout:item.content.kind,markdown:style.kind==="markdown"&&(!desktop||editing)?markdownState(item.label,editing?.selection()??{start:0,end:0}):undefined,
    command:(action:MarkdownAction)=>{if(!editing&&editor.selection===item.id&&editor.doc.objects[item.id]===item)startCard(item);textOverlay.card?.markdown(action);},
    capabilities:style.kind==="markdown"?cardCapabilities:isPlainSticky(item)?standaloneCapabilities:stickyCapabilities,
    backgroundColors:style.kind==="sticky"?stickyColors:undefined,
    values:{color:cardInk(item,activeTheme),autoInk:!style.color,background:item.fill==="transparent"?undefined:item.fill,
      fontFamily:style.fontFamily??"system",fontSize:style.fontSize,fontWeight:style.fontWeight??400,italic:Boolean(style.italic),
      strike:style.strike,underline:style.underline,align:style.align??"left"},get composing(){return editing?.composing;},
    apply:(change:FormatChange,gesture?:FormatGesture)=>{
      if(editing&&textOverlay.card===editing){editing.apply(change,gesture);return;}
      const current=editor.doc.objects[item.id];
      if(textOverlay.active||editor.busy||editor.generation!==generation||editor.selection!==item.id||editor.selectionLocked||!isCard(current))return;
      if(change.list||change.link){startCard(current);textOverlay.card?.apply(change);return;}
      const next=fittedCard(styledCard(current,change));
      editor.commitEdit({label:"设置"+cardName(style.kind)+"格式",patches:[{op:"putObject",value:next}]},generation,undefined,undefined,formatSeries(gesture,editor.history));
    },focus:()=>{if(textOverlay.card)textOverlay.card.focus();else canvas.focus({preventScroll:true});}}};
});
let cameraTrim:ReturnType<typeof setTimeout>|undefined,lastCameraUse=0;
let lastZoomRaster=-Infinity;
// Retain reversal levels across short pauses, then keep only the current
// surface. There is at most one timer, even on a high-refresh-rate display.
const trimDelay=3500;
function trimCameraLevels(){
  const remaining=trimDelay-(performance.now()-lastCameraUse);
  if(remaining>0){cameraTrim=setTimeout(trimCameraLevels,Math.ceil(remaining));return;}
  cameraTrim=undefined;
  cameraRaster.clearPositions(true);
}
const previewWarmup=new PreviewScheduler();
// Prepare immutable text and photo pixels only when there is time between
// inputs. On dense boards assemble the ordinary first zoom level in batches.
function prepareMotionPreviews(dense:boolean){
  const tiles=cameraRaster.cards;
  if(!tiles||typeof OffscreenCanvas==="undefined"||!window.requestIdleCallback)return;
  const photos=new PhotoPass(tiles.budget);
  const camera=editor.camera,paint=priorPaint;
  const scale=cameraRaster.previewRatio(width,height,ratio,camera.zoom)*camera.zoom;
  let candidates:readonly DrawGroup[]|undefined,index=0;
  previewWarmup.schedule(shouldYield=>{
    if(lifetime.signal.aborted||viewportPaused||editor.busy||repaintMain||!paint||paint!==priorPaint||
      editor.camera!==camera||paint.doc!==editor.doc||paint.visibility!==editor.visibilityRevision)return false;
    if(dense)return cameraRaster.prepareZoom(camera,width,height,ratio,activeTheme,rasterGroups,id=>imageCache.get(id),shouldYield);
    if(!candidates){
      tiles.pages.begin();
      const nearby=projector.query({min:screenToWorld({x:-width*.65,y:-height*.65},camera),
        max:screenToWorld({x:width*1.65,y:height*1.65},camera)});
      const centre=screenToWorld({x:width/2,y:height/2},camera);
      const distance=({bounds:{min,max}}:DrawGroup)=>Math.max(0,min.y-centre.y,centre.y-max.y)+Math.max(0,min.x-centre.x,centre.x-max.x);
      candidates=[...nearby.filter(g=>{
        const obj=editor.doc.objects[g.id];
        return obj?.kind==="shape"&&obj.content?.kind==="markdown"&&obj.label.length>=512;
      }).sort((a,b)=>distance(a)-distance(b)),
        ...nearby.filter(g=>editor.doc.objects[g.id]?.kind==="image")];
    }
    photos.begin(3);
    let count=0;
    while(index<candidates.length){
      if(shouldYield())return true;
      const group=candidates[index++],obj=editor.doc.objects[group.id];
      if(obj?.kind==="shape"){
        const result=view.warmCard(group,tiles,scale);
        if(result==="continue")index--;
        if(result)break;
      }
      if(obj?.kind==="image"){
        const source=imageCache.get(obj.assetId);
        if(source&&photos.warm(source,obj.width*scale,obj.height*scale)&&++count>=3)break;
      }
    }
    return index<candidates.length;
  });
}
const stationaryRaster=new CameraRaster("stationary",filesOnCanvas.frame),dragRaster=new CameraRaster("translation",filesOnCanvas.frame);
const foregroundRaster=new CameraRaster("foreground",filesOnCanvas.frame);
const marqueeRasterKey=Symbol("marquee");
let interactionRasterKey:MovePlan|typeof marqueeRasterKey|undefined;
let translationCandidates:{doc:BoardDocument;plan:MovePlan;visibility:number;layer:ReturnType<SceneProjection["translationLayer"]>}|undefined;
type DragPreparation={ids:readonly Id[];doc:BoardDocument;camera:Camera;visibility:number;frame?:number;
  setup?:DragSetup;layer?:ReturnType<SceneProjection["translationLayer"]>};
let preparedDrag:DragPreparation|undefined;
function clearInteractionRaster(){
  if(preparedDrag?.frame!==undefined)cancelAnimationFrame(preparedDrag.frame);
  preparedDrag=undefined;
  stationaryRaster.clear();dragRaster.clear();foregroundRaster.clear();interactionRasterKey=undefined;
}
// Prepare only immutable selections. The real drag takes ownership of the
// same layer and finishes any remaining batches if input arrives early.
function prepareSelectedLayer(ids:readonly Id[]){
  if(preparedDrag||ids.length<120||typeof OffscreenCanvas==="undefined")return;
  const {doc,camera,visibilityRevision:visibility}=editor;
  const job:DragPreparation={ids,doc,camera,visibility};
  preparedDrag=job;
  function next(){
    job.frame=undefined;
    if(preparedDrag!==job||lifetime.signal.aborted)return;
    if(editor.selectedIds!==ids||editor.doc!==doc||editor.camera!==camera||editor.visibilityRevision!==visibility||
      editor.busy&&!editor.draggingObjects||motion.active||scenePatch.size||viewportPaused||repaintMain){clearInteractionRaster();return;}
    const until=performance.now()+3;
    if(!job.setup){
      // Don't run section membership or connector routing speculatively.
      if(ids.some(id=>!["image","ink","attachment","shape","timer"].includes(doc.objects[id]?.kind)))return;
      const region={min:screenToWorld({x:0,y:0},camera),max:screenToWorld({x:width,y:height},camera)};
      const setup=projector.prepareDrag(ids,region,camera.zoom);
      const layer=projector.translationLayer(setup.plan);
      if(!layer||layer.ids.size!==ids.length)return;
      job.setup=setup;job.layer=layer;
      cameraRaster.clear();
      if(priorPaint?.snapshot&&ids.length===doc.order.length)return;
    }
    const layer=job.layer!;
    if(!dragRaster.paint(camera,width,height,ratio,activeTheme,region=>
      rasterGroups(region,layer.ids),id=>imageCache.get(id),false,undefined,until)){
      job.frame=requestAnimationFrame(next);
    }
  }
  job.frame=requestAnimationFrame(next);
}
function movingLayer(plan:MovePlan){
  if(plan.movers.length<120)return;
  const {doc,visibilityRevision:visibility}=editor;
  if(translationCandidates?.plan!==plan||translationCandidates.doc!==doc||translationCandidates.visibility!==visibility){
    translationCandidates={doc,plan,visibility,layer:projector.translationLayer(plan)};
  }
  return translationCandidates.layer;
}
const rateKey="mg-canvas:workspace-frame-rate";
let frameDebug:{meter:FrameMeter;pace:FramePace;trace:FrameTrace}|undefined;
let debugRate:FrameRate="unlimited";
function setDebugRate(rate:FrameRate){
  if(!frameDebug)return;
  ui.patch("frame-rate",{value:rate});
  frameDebug.trace.pause();frameDebug.pace.set(rate);frameDebug.meter.setCap(rate);
}
function setFrameDebug(enabled:boolean){
  if(enabled){
    if(!webJoin)try{debugRate=frameRate(window.localStorage.getItem(rateKey)??debugRate);}catch{/* Use the session preference. */}
    frameDebug={meter:new FrameMeter(next=>ui.frameMeter.set(next)),pace:new FramePace(),trace:new FrameTrace()};
    setDebugRate(debugRate);
    if(viewportPaused)frameDebug.meter.setPaused(true);
  }else if(frameDebug){
    frameDebug.meter.dispose();frameDebug.trace.dispose();frameDebug=undefined;
    ui.frameMeter.set(undefined);
  }else return;
  ui.patch("frame-debug",{"aria-checked":enabled});ui.preferences.changed();
}
function changeDebugRate(event:Event){
  if(!frameDebug)return;
  debugRate=frameRate((event.target as HTMLSelectElement).value);
  setDebugRate(debugRate);ui.preferences.changed();
  try{window.localStorage.setItem(rateKey,debugRate);}catch{/* This session keeps the chosen limit. */}
}
ui.on("frame-debug","click",()=>setFrameDebug(!frameDebug));
ui.on("frame-rate","change",changeDebugRate);
function imagePaintChanged(decoded?:Id){
  // A decoded image changes the composite, not the immutable text layouts.
  // Retain warmed glyphs while neighbouring images finish one after another.
  cameraRaster.clearPositions();clearInteractionRaster();
  const repair=decoded&&priorPaint?.missing?.loaded(decoded);
  // Never copy a stale placeholder into a new camera. When all pending
  // rectangles have landed, the original clean surface is reusable again.
  if(priorPaint)priorPaint={...priorPaint,restoreClean:!!repair&&(priorPaint.clean||priorPaint.restoreClean),
    clean:false,canDamage:false,snapshot:undefined};
  if(repair)requestPointerFeedback();
  else invalidate();
}
function createImageCache():ImageCache{
  const cache=new ImageCache(decoded=>{
    if(cache===imageCache)imagePaintChanged(decoded);
  },()=>{
    if(cache!==imageCache)return;
    showCanvasNotice(tr("图片无法显示，工程仍保留原始文件。"));updateStatus();
  },cameraRaster.cards!.budget,()=>zoomLayerPixels(width*height*(window.devicePixelRatio||1)**2,android)>4_000_000);
  return cache;
}
let imageCache=createImageCache();
let animationDamage:Rect|undefined,windowFocused=document.hasFocus();
let timers:ReturnType<typeof boardTimers>|undefined;
let timerRevision=0;
function projectSnapshot(target=externalFiles.target){
  return rebaseReferences(timers?.snapshot()??editor.doc,externalFiles.base,target);
}
function timerChanged(){
  timerRevision++;
  desktopEdited();
  original?.changed();
  recovery?.changed();
  obsidian?.timerChanged();
}
// Even an otherwise clean file needs the final elapsed time, not the last idle checkpoint.
function checkpointClocks(){
  if(timers?.advancing())timerChanged();
}
function repaintTimer(id:Id,bounds:Rect,cacheOnly?:boolean){
  cameraRaster.invalidateContent(id,bounds);
  stationaryRaster.invalidateContent(id,bounds);
  dragRaster.invalidateContent(id,bounds);
  foregroundRaster.invalidateContent(id,bounds);
  if(priorPaint){priorPaint.snapshot=undefined;priorPaint.clean=false;}
  if(cacheOnly)return;
  const {min,max}=visibleWorld(editor.camera);
  if(bounds.min.x>max.x||bounds.min.y>max.y||bounds.max.x<min.x||bounds.max.y<min.y)return;
  animationDamage=mergeBounds(animationDamage,bounds);
  requestPointerFeedback();
}
// Summary boards can also own timers without changing their schema version.
// This also covers paste, project replacement, and undo of the last deletion.
function updateTimerPresence(){
  if(editor.doc.schemaVersion>=14){
    if(timers)return;
    timers=boardTimers(editor,canvas,repaintTimer,{
      changed:timerChanged,
      locate:id=>{
        if(reopening||closingDesktop||textOverlay.inComposition)return;
        const item=editor.doc.objects[id];
        if(item?.kind==="timer"){revealCanvasBox(item);canvas.focus({preventScroll:true});}
      },
      note:(item,text)=>{
        const card=newPastedSticky(gridTarget({x:item.at.x,y:item.at.y+item.height+24},editor.activeGrid),text);
        if(editor.commitEdit({label:tr("贴为便签"),patches:[{op:"putObject",value:card}]},editor.generation,[card.id])){
          revealCanvasBox(card);canvas.focus({preventScroll:true});
        }
      }
    });
    if(viewportPaused)timers.suspend(true);
  }else{
    if(!timers)return;
    timers.dispose();timers=undefined;
  }
  hosts.setTimerState(timers?.state);
}
if(editor.doc.schemaVersion>=14)updateTimerPresence();
function rasterGroups(region:Rect,ids?:ReadonlySet<Id>){
  const scene=projector.query(region);
  const groups=ids?scene.filter(group=>ids.has(group.id)):scene;
  return timers?.paint(groups)??groups;
}
const animations=new CanvasAnimations(viewport,bounds=>{
  if(!bounds){invalidate();return;}
  cameraRaster.clear();clearInteractionRaster();
  animationDamage=mergeBounds(animationDamage,bounds);
  requestPointerFeedback();
},motionAllowed());
const requestDisplay=createViewportFrameRequest(displayFrame,lifetime.signal);
let repaintMain=false,hoverPoint:Point|undefined,hoveringConnection=false;
let pendingPreview:{id:number;point:Point;snap:boolean;bypass:boolean}|undefined;
let flushingPreview=false;
let interactionMask:ReadonlySet<Id>|undefined;
let nativeFaces:ReadonlySet<Id>=new Set();
let todoFaces:ReadonlySet<Id>=new Set();
let todos:ReturnType<typeof import("./interaction-workbench.ts").mountTodos>|undefined;
let loadingTodos:ReturnType<typeof mountTodoLayer>|undefined;
let scriptedFrame:import("../features/interaction-animation.ts").AnimationFrame|undefined;
let scriptedCanvas:typeof scriptedFrame;
// Native controls paint in their DOM layer. Keep their projections for snapshots,
// but avoid projecting geometry or repainting the board for a control-only app.
function presentScriptedFrame(frame:typeof scriptedFrame){
  const previous=scriptedCanvas;
  scriptedFrame=frame;
  scriptedCanvas=frame;
  if(frame&&nativeFaces.size){
    const objects=new Map<Id,BoardObject>();
    for(const [id,value] of frame.objects)if(!nativeFaces.has(id))objects.set(id,value);
    scriptedCanvas=objects.size?{...frame,objects}:undefined;
  }
  if(previous||scriptedCanvas){
    scenePatchDirty=true;priorPaint=undefined;lastPick=undefined;invalidate();
  }
}
let readRuntime:ReturnType<typeof import("./interaction-workbench.ts").openWorkbench>|undefined;
let priorPaint:{camera:Camera;doc:BoardDocument;patch:ReadonlyMap<Id,DrawGroup>;visibility:number;selection:readonly Id[];
  missing?:ImageDamage;
  restoreClean?:boolean;
  topics:typeof editor.selectedTopics;selectionFrame?:Rect;
  costlyView:boolean;drawnSelection:readonly Id[];guides:EditorSession["alignmentGuides"];
  snapshot?:{pixels:OffscreenCanvas;camera:Camera;assets:Set<Id>};
  width:number;height:number;ratio:number;theme:WorkspaceTheme;assets:Set<Id>;canDamage:boolean;clean:boolean}|undefined;
let cameraSettle:ReturnType<typeof setTimeout>|undefined;
let movingFiles=false;
let sharpenNext=false;
let space=false,snapMoves=false,snapGrid=false;
let nudge:NudgeGesture|undefined;
function syncSnapping(){
  if(mounted)flushPointerPreview();
  editor.setSnapping(snapMoves,snapGrid?ui.canvasBackground.read():"none");
  if(mounted){updateChrome();paintPlacement();}
}
const selectionPreferences=bindSelectionPreferences(ui,lifetime.signal);
editor.marqueeMode=selectionPreferences.marqueeMode;
const groupPreferences=bindGroupIsolationPreferences(ui,lifetime.signal,()=>{
  if(mounted){updateChrome();if(editor.editingGroup)assetPaintChanged();}
});
bindDockStyle(ui,lifetime.signal,style=>{
  workspaceRoot.dataset.dockStyle=style;
  layoutController?.schedule();
});
bindNoteStyle(ui,lifetime.signal,style=>{
  viewport.dataset.noteStyle=style;
  elementNoteBubbles.setStyle(style);
  if(mounted){placeNoteEditor();invalidate();}
});
type RightPress={id:number;start:Point;lastPanPoint?:Point};
let rightPress:RightPress|undefined;
let rightContextPointer:number|undefined;
let penCanvasPress=false;
let multiSelect=false;
let touchMenuPress:{id:number;point:Point;time:number}|undefined;
setSceneLanguage(language());
const summaries:MindSummaryEditor=new MindSummaryEditor(editor,ui,canvas,textOverlay,{
  ready:()=>!lockControlsBusy()&&!flow.working&&!closingDesktop&&!outlineEditor.active,
  prepare:()=>{multiSelect=false;mind.reset();formatBar.close();resetInspectorForCanvas();},
  refresh:()=>{updateChrome();placeOverlay();invalidate();},invalidate,notice:showCanvasNotice,
  dismiss:()=>dismissArrange(true),frame:bounds=>{zoomMotion.cancel();editor.setCamera(fitCanvas([],canvasViewport(true),bounds));},
  copy:text=>writePlainClipboard(text),endFocus:endNodeFocus,
  reveal:(box,size)=>{if((!size||!focusNode(box,size))&&!android)keepTopicVisible(box);},
});
const projector:SceneProjection = new SceneProjection(editor.doc);
let avoidance:import("../session/object-avoidance.ts").ObjectAvoidance|undefined;
const downstream=new DownstreamAction(editor,projector,()=>{updateChrome();invalidate();});
let scenePatchDirty=false;
let scenePatch:ReadonlyMap<string,DrawGroup>=new Map();
let lastPick:{screen:Point;touch:boolean;camera:Camera;doc:BoardDocument;patch:typeof scenePatch;visibility:number;
  point:Point;tolerance:number;near:readonly DrawGroup[];hit?:SceneHit;outside:boolean}|undefined;
let inspectorDraft:{form:HTMLElement;reset():boolean;dispose():void;syncMode?():void;syncTheme?(theme:WorkspaceTheme):void;syncDraft?(draft?:BoardObject):void}|undefined;
let imageOptions:ReturnType<typeof imageProperties>["options"]|undefined;
let sceneDoc = editor.doc;
let openingProjection:SceneProjection|undefined;
let startupPreview:{projection:SceneProjection;theme:string;view?:ProjectNames["view"]}|undefined;
let scenePreview = editor.preview;
let picturePreview:typeof editor.preview;
let previewWindow:{camera:Camera;width:number;height:number}|undefined;
let lastSceneDraft:TopicDraft|undefined;
let lastRevealed:MindMap|undefined;
let layersDoc:typeof editor.doc|undefined;
let layerSelection:readonly string[]=[];
let layerScope:Id|undefined;
let layerRows=new Map<Id,LayerEntry>(),rowSerial=0;
function layerElement(id:Id){return layers?.querySelector<HTMLButtonElement>('[data-id="'+CSS.escape(id)+'"]');}
let renderedLocks=-1,renderedVisibility=-1;
const lockButton=root.querySelector<HTMLButtonElement>("#layer-lock"),unlockButton=root.querySelector<HTMLButtonElement>("#layer-unlock");
const layerSearch=layers&&new LayerSearch(),layerPanel=root.querySelector<HTMLElement>("#layers-panel"),searchClear=root.querySelector<HTMLButtonElement>("#layer-search-clear");
let listedLayers:readonly Id[]=[],layerTerm="",searchInput:HTMLInputElement;
let composingLayerSearch=false,layerCompositionEnd=-Infinity;
let searchMapId:Id|undefined;
const treeHost=root.querySelector<HTMLElement>("#topic-tree");
const topicTree=createTopicTree();
function createTopicTree(){
  const topicTree=treeHost&&new TopicTree(treeHost,model=>present(()=>ui.topics.set(model)),{
    shortcuts,
    choose:chooseTreeTopic,
    history:redo=>{if(!lockControlsBusy())changeHistory(redo);},
    reorder:(ref,delta)=>{if(!lockControlsBusy()&&mind.selected?.mapId===ref.mapId&&mind.selected.topicId===ref.topicId)reorderTopic(editor,ref,delta,true);},
    edit:(ref,action)=>{if(chooseTreeTopic(ref))requestTopic(action==="rename"?undefined:action,true,true);},
    search:()=>searchInput?.focus({preventScroll:true}),
    clear:()=>{clearLayerInput();applyLayerSearch("");},
    canvas:()=>{dismissCanvasPanel();canvas.focus({preventScroll:true});},
  });
  return topicTree;
}
function outlinePanelMode(body?:OutlineBody){
  if(!body)return;
  if((body.selected?.size??0)>1)return "multiple";
  if(body.search||body.unfinished||body.branch===body.cursor)return "fixed";
}
const outlineEditor:MindOutlineEditor=new MindOutlineEditor(editor,required("mind-workbench"),model=>{
  const previous=ui.mindOutline.read()?.body;
  present(()=>ui.mindOutline.set(model));
  if(Boolean(previous)===Boolean(model?.body)){
    if(outlinePanelMode(previous)!==outlinePanelMode(model?.body)){
      outlinePropertiesPending=true;syncMindPanel();
    }
    return;
  }
  if(model?.body){
    animations.suspend();
    // The outline can display topic properties even if the canvas was showing
    // a floating formatter. Populate the form only when its panel is visible.
    mindPanelAvailable=desktop||!model.body.locked;
    outlinePropertiesPending=true;
    syncMindPanel();
  }else updateSelectionControls();
  invalidate();
},{
  picture:ref=>viewNodeOriginal(getMap(editor,ref.mapId)?.topics[ref.topicId]?.image?.assetId),
  ready:()=>!lockControlsBusy()&&!textOverlay.active&&!flow.working&&!closingDesktop&&!(paths.mode==="draw"&&paths.points.length),
  prepare:()=>{
    resetInspectorForCanvas();dismissArrange();dismissCanvasPanel();formatBar.close();
    stickers.dismiss();
    ui.patch("mind-workbench-status",{hidden:true,caption:""});
    setInkMode(false);
    if(flow.mode||paths.mode)setFlowMode();
    if(textArmed)armText(false);
    if(editor.tool!=="select")editor.setTool("select");
    if(mind.armed)mind.armCreate(false);
  },
  canvas:ref=>{
    dismissArrange();
    const topic=ref??singleTopicSelection();
    if(topic&&!chooseTreeTopic(topic)){
      const map=getMap(editor,topic.mapId),row=map&&topicBox(map,topic.topicId);
      if(row)keepTopicVisible(row.box);else revealLayerObject(topic.mapId);
    }
    canvas.focus({preventScroll:true});invalidate();
  },
  focused:focusedMapTopic,
  select:focusOutlineTopic,
  edit:(ref,relation)=>{if(focusOutlineTopic(ref))requestTopic(relation);},
  finish:()=>{if(textOverlay.finishOutside(null))outlineEditor.focus();},
  shortcuts,history:changeHistory,menu:openOutlineMenu,
  nativeClipboard:!!nativeWrite,
  note:ref=>openElementNotes({objectId:ref.mapId,topicId:ref.topicId}),
  notice:message=>clipboardStatus(message),
  write:async(map,ids,cut)=>{
    const fragment=captureClipboard(editor.doc,[map.id],vault,editor.hiddenIds,new Map([[map.id,ids]]));
    if(!fragment?.topic)throw new Error(tr("无法复制当前分支。"));
    selectionClipboard.cancel();
    const contents=canvasClipboardContents(fragment);
    if(cut&&!nativeWrite){
      if(!allowPrivateCopy())throw new Error(tr("取消"));
      if(!navigator.clipboard?.write||typeof ClipboardItem!=="function")throw new Error(tr("当前环境无法确认剪贴板写入。"));
      await writeClipboardContents(navigator.clipboard,contents);
    }else await writeCanvasClipboard(contents);
  },
  read:async()=>{
    if(!nativeWrite){
      if(!navigator.clipboard)throw new Error(tr("请使用系统粘贴快捷键。"));
      return readClipboardContents(navigator.clipboard);
    }
    const transfer=await readNativeClipboard();
    return {text:transfer.getData("text/plain"),html:transfer.getData("text/html")};
  },
  paste:(ref,contents)=>{
    const {payload,rows}=readCanvasClipboard(contents);
    if(payload){
      const fragment=decodeClipboard(payload);
      if(!fragment?.topic){clipboardStatus(tr("请选择脑图分支或文字大纲粘贴。"));return;}
      pasteAsChild(fragment,ref);
    }else if(rows){
      const imported=importTopicRows(editor,rows,{x:0,y:0},{target:ref,label:"粘贴 XMind 脑图"});
      if(imported)outlineEditor.select(imported.topicId);
    }else if(contents.text.trim())openMindOutline(ref,contents.text);
    else clipboardStatus(tr("剪贴板中没有可粘贴的主题。"));
  },
});
let layerReturn:{page:number;anchor?:Id;scroll:number;selection?:Id}|undefined;
let layerPage=0,renderedLayerPage=-1,layerSession=editor.generation;
let savedHint:string|undefined;
let temporaryNotice:string|undefined,noticeTimer:ReturnType<typeof setTimeout>|undefined;
let versionWarning:string|undefined,versionTimer:ReturnType<typeof setTimeout>|undefined;
cleanups.push(()=>clearTimeout(versionTimer));
// A successful primary save must not immediately hide a backup failure.
function warnVersion(message:string){
  if(lifetime.signal.aborted)return;
  clearTimeout(versionTimer);
  versionWarning=message;
  versionTimer=setTimeout(()=>{versionWarning=undefined;updateStatus();},10000);
  updateStatus();
}
let outlineNoticeTimer:ReturnType<typeof setTimeout>|undefined;
cleanups.push(()=>{clearTimeout(noticeTimer);clearTimeout(outlineNoticeTimer);});
editor.confirmLostBindings=ids=>window.confirm(tr("这次修改会使 ")+ids.length+tr(" 个对象的联动或前置关系失效。\n")+
  ids.slice(0,8).map(id=>{
    const item=editor.doc.objects[id];
    return (item?.kind==="shape"?item.label:item?.kind==="mindmap"?item.topics[item.rootId].text:"")||id;
  }).join("、")+tr("\n继续修改？可以撤销恢复。"));
editor.onOutsideEdit=()=>{savedHint=tr("本次操作会修改组外对象，请先退出隔离。");updateStatus();};
editor.onHiddenEdit=()=>{savedHint=tr("本次操作会修改隐藏图层，先显示相关图层即可继续。");updateStatus();};
editor.onLockedEdit=()=>{savedHint=tr("本次操作涉及锁定对象，请先选中并解锁。");updateStatus();};
editor.onTaskLinkError=taskLinks.inspector.problem;
let storageRead:"checking"|"ready"|"failed"="checking";
let unopenedLocalBoard=false;
let activeCopy:CopySlot|undefined, defaultCopy:CopySlot|undefined;
let importedVersion:BoardDocument["schemaVersion"]|undefined;
let hasStorage=false, requireChoice=false, unreadableCopy=false;
let recoveryChoices:CopySlot[]=[];
let saveConflict=false;
const localCopies=openBrowserCopies();
function openBrowserCopies(){
  const localCopies=bridgePage||desktopFiles||portable||webJoin?undefined:openLocalBoardCopies(window,lifetime.signal);
  return localCopies;
}

async function inspectCopies(startup=false):Promise<Copies>{
  const result=await localCopies!.inspect(startup);
  lifetime.signal.throwIfAborted();
  ({available:hasStorage,unreadable:unreadableCopy,requireChoice,defaultCopy,choices:recoveryChoices}=result);
  return result.copies;
}
function alternateCopies(selected:CopySlot|undefined):CopySlot[]{
  return recoveryChoices.filter(slot=>slot!==selected);
}
function writeSlot(){
  return localCopies?.target(editor.doc.schemaVersion,importedVersion,activeCopy);
}
function canSaveLocally():boolean{
  if(storageRead!=="ready"||saveConflict||!activeCopy)return false;
  const target=writeSlot();
  if(!target)return false;
  if(target==="fallback")return activeCopy==="fallback";
  return activeCopy===target||localCopies!.vacant(target);
}

const glyphs: Record<BoardObject["kind"],string> = { shape:"□",connector:"↗",mindmap:"⤳",text:"T",image:"▧",attachment:"↓",ink:"✎",path:"⌁",table:"⊞",gantt:"☷",calendar:"▦",timer:"◷",section:"▤" };
function node<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string,cls?:string):HTMLElementTagNameMap[K] {
  const e=document.createElement(tag);
  if (text!==undefined) e.textContent=text;
  if (cls) e.className=cls;
  return e;
}
function withinLayerPage(id:Id,source=listedLayers):boolean{
  const page=pageOfLayer(source,id);if(page<0)return false;
  layerPage=page;return true;
}
function showLayer(id:Id,focus=false){
  const row=layerElement(id);
  if(focus)row?.focus({preventScroll:true});
  row?.scrollIntoView?.({block:"nearest",inline:"nearest"});
}
function applyLayerSearch(raw:string,locate?:Id){
  if(!layerPanel)return;
  ui.patch("layer-search-clear",{hidden:!raw});
  const query=layerQuery(raw);if(query===layerTerm)return;
  let reveal:Id|undefined,scroll=0;
  if(!layerTerm)layerReturn={page:layerPage,anchor:layerRows.keys().next().value,scroll:layerPanel.scrollTop,selection:editor.selection};
  layerPage=0;
  if(!query&&layerReturn){
    reveal=locate??(editor.selection!==layerReturn.selection?editor.selection:undefined);
    layerPage=layerReturn.page;
    if(reveal)withinLayerPage(reveal,editor.doc.order);
    else{
      if(layerReturn.anchor)withinLayerPage(layerReturn.anchor,editor.doc.order);
      scroll=layerReturn.scroll;
    }
    layerReturn=undefined;
  }
  layerTerm=query;updateLayers();
  layerPanel.scrollTop=scroll;
  if(reveal)showLayer(reveal);
}
function layerSearchKey(event:KeyboardEvent){
  if(event.key!=="Escape"||composingLayerSearch||event.isComposing||event.keyCode===229||performance.now()-layerCompositionEnd<45||
    event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  event.preventDefault();event.stopPropagation();if(event.repeat)return;
  if(searchInput.value){
    searchInput.value="";searchInput.focus({preventScroll:true});applyLayerSearch("");
  }else canvas.focus({preventScroll:true});
}
function mountLayerSearch(){
  const oldFocus=searchInput&&document.activeElement===searchInput;
  if(searchInput)present(()=>ui.searchVersion.set(ui.searchVersion.read()+1));
  const input=required<HTMLInputElement>("layer-search"),generation=editor.generation;
  searchInput=input;composingLayerSearch=false;layerCompositionEnd=-Infinity;
  ui.patch("layer-search-clear",{hidden:true});
  const active=(event:Event)=>event.target===input&&input===searchInput&&editor.generation===generation;
  ui.on("layer-search","compositionstart",event=>{if(active(event))composingLayerSearch=true;});
  ui.on("layer-search","compositionend",event=>{
    if(!active(event))return;composingLayerSearch=false;layerCompositionEnd=performance.now();applyLayerSearch(input.value);
  });
  ui.on("layer-search","input",event=>{
    if(active(event)&&!composingLayerSearch&&!(event as InputEvent).isComposing)applyLayerSearch(input.value);
  });
  ui.on("layer-search","keydown",event=>{if(active(event))layerSearchKey(event);});
  if(oldFocus)input.focus({preventScroll:true});
}
function clearLayerInput(){
  // A late native compositionend belongs to the detached field after an explicit clear.
  if(composingLayerSearch)mountLayerSearch();else searchInput.value="";
}
function updateLayers(change?:ChangeSet){
  if(!layerPanel||!topicTree||!layerSearch)return;
  const newBoard=layerSession!==editor.generation,locksChanged=renderedLocks!==editor.lockRevision;
  const visibilityChanged=renderedVisibility!==editor.visibilityRevision;
  renderedLocks=editor.lockRevision;renderedVisibility=editor.visibilityRevision;
  if(newBoard){
    layerTerm="";layerPage=0;layerReturn=undefined;layerSession=editor.generation;layerPanel.scrollTop=0;ui.patch("layer-search-clear",{hidden:true});
  }
  const map=editor.selectedIds.length===1&&editor.selection?getMap(editor,editor.selection):undefined;
  syncLayerSearch();
  topicTree.sync(map,mind.selected?.mapId===map?.id?mind.selected?.topicId:undefined,Boolean(map&&editor.isLocked(map.id)),editor.generation,layerTerm);
  const before=listedLayers;
  listedLayers=layerSearch.list(editor.doc,layerTerm,change);
  const listChanged=before!==listedLayers;
  const focusedId=keyboardLayer(document.activeElement)?.dataset.id;
  const selectionChanged=layerSelection!==editor.selectedIds||layerScope!==editor.editingGroup,selected=editor.selection;
  layerScope=editor.editingGroup;
  // Keep the focused result on its page when it remains part of the new selection.
  const follow=selectionChanged&&selected&&!layerRows.has(selected)&&
    !(focusedId&&editor.selectedIds.includes(focusedId))&&withinLayerPage(selected);
  if(focusedId&&listChanged&&!newBoard)withinLayerPage(focusedId);
  const count=listedLayers.length,pages=Math.max(1,Math.ceil(count/LAYER_PAGE_SIZE));
  layerPage=Math.min(layerPage,pages-1);
  refreshRows();
  if(follow&&selected)showLayer(selected);
  layersDoc=editor.doc;layerSelection=editor.selectedIds;
  syncLayerPaging();

  function syncLayerSearch(){
    const scopeChanged=searchMapId!==map?.id;
    if(!searchInput||newBoard||scopeChanged&&composingLayerSearch){
      mountLayerSearch();searchInput.value=layerTerm;ui.patch("layer-search-clear",{hidden:!layerTerm});
    }
    if(scopeChanged||newBoard||!layersDoc){
      ui.patch("layer-search",{placeholder:map?tr("搜索图层或当前脑图主题"):tr("搜索图层名称"),
        "aria-label":map?tr("按名称搜索图层及当前脑图的全部主题"):tr("按名称搜索图层"),"aria-controls":map?"layers topic-tree-list":"layers"});
      searchMapId=map?.id;
    }
  }

  function refreshRows(){
    if(newBoard||listChanged||renderedLayerPage!==layerPage||selectionChanged||locksChanged||visibilityChanged||layersDoc!==editor.doc){
      const ids=layerPageIds(listedLayers,layerPage),next=new Map<Id,LayerEntry>(),picked=new Set(editor.selectedIds);
      const orderChanged=layersDoc?.order!==editor.doc.order;
      collectPage();
      function collectPage(){
        for(const id of ids){
          const old=layerRows.get(id),object=editor.doc.objects[id],label=title(object),group=flowGroupOf(editor.doc,id);
          const locked=editor.isLocked(id),hidden=editor.isHidden(id),restore=hidden?restoreCaption(id):"";
          const entry:LayerEntry={id,outside:!editor.isInEditingScope(id),key:!old||newBoard||orderChanged&&focusedId===id?++rowSerial:old.key,
            kind:object.kind,glyph:glyphs[object.kind],group,label,locked,hidden,selected:picked.has(id),
            title:(group?groupName(group)+" · ":"")+label+(locked?tr(" · 已锁定"):"")+(hidden?tr(" · 已隐藏 · ")+restore:""),
            accessible:label+(locked?tr("，已锁定"):"")+(hidden?tr("，已隐藏，")+restore:""),
            visibility:hidden?(editor.hasHiddenEndpoint(id)?tr("显示线及端点"):tr("已隐藏 · 显示")):""};
          next.set(id,old&&Object.keys(entry).every(k=>Reflect.get(entry,k)===Reflect.get(old,k))?old:entry);
        }
      }
      renderedLayerPage=layerPage;
      const rows=[...next.values()],before=ui.layers.read();
      layerRows=next;
      if(rows.length!==before.length||rows.some((r,i)=>r!==before[i])){
        present(()=>ui.layers.set(rows));
        if(focusedId)(newBoard?canvas:layerElement(focusedId)??(layerTerm?searchInput:canvas)).focus({preventScroll:true});
      }
    }
  }

  function syncLayerPaging(){
    const canLocate=Boolean(selected&&!layerRows.has(selected));
    ui.patch("layer-paging",{hidden:pages<2&&!canLocate});
    ui.patch("layer-page-controls",{hidden:pages<2});
    ui.patch("layer-page-read",{caption:(layerPage+1)+" / "+pages+tr(" 页（")+count+tr(" 层）")});
    ui.patch("layer-newer",{disabled:layerPage===0});
    ui.patch("layer-older",{disabled:layerPage+1>=pages});
    ui.patch("layer-locate",{disabled:!canLocate});
    const message=layerTerm?(map?tr("整板图层匹配 ")+count+tr(" 项"):count?tr("找到 ")+count+tr(" 个图层"):tr("未找到匹配图层")):"";
    ui.patch("layer-results",{hidden:!message,caption:message});
  }
}
function wholePathMode(){
  return !stickers.armed&&!paths.mode&&!inkArmed&&!textArmed&&!textOverlay.active&&!mind.active&&!mind.armed&&
    !flow.mode&&!flow.working&&!space&&editor.tool==="select";
}
function canvasCodeCopiesActive(){
  return wholePathMode()&&!flow.mode&&!editor.busy&&!motion.active&&!reopening&&!outlineEditor.active;
}
const groupLabel=(action:GroupAction)=>action==="group"&&editor.selectedTopics.size?chromeText.groupWithMap:groupLabels[action];
const groupKey=(action:GroupAction)=>shortcutLabel(action==="leave"?"cancel":action);
function availableGroupActions():GroupAction[]{
  const actions:GroupAction[]=[];
  if(editor.editingGroup)actions.push("leave");
  if(editor.selectedGroup)actions.push("enter");
  if(editor.canGroup)actions.push("group");
  if(editor.canUngroup)actions.push("ungroup");
  return actions;
}
function invokeGroup(action:GroupAction,member?:Id|null):boolean{
  if(desktop&&localSelection())return false;
  if(lockControlsBusy()||textOverlay.active||paths.mode||inkArmed||textArmed||mind.active||mind.armed||flow.working)return false;
  inspectorDraft?.reset();
  if(action==="enter")return editor.enterGroup(member??undefined);
  if(action==="leave")return editor.leaveGroup(member);
  if(action==="ungroup")return editor.ungroupSelection();
  return editor.groupSelection();
}
function groupName(id:Id):string{
  const unit=groupUnit(editor.doc,id),first=unit.find(key=>editor.doc.objects[key].kind!=="connector")??unit[0];
  return first?tr("分组（")+unit.length+"） · "+title(editor.doc.objects[first]):tr("分组");
}
function syncIsolation(){
  const path=editor.groupPath;
  ui.isolation.set(path.length?{path:path.map(groupName),back:level=>{
    const target=level===undefined?undefined:level<0?null:path[level];
    if(lockControlsBusy()||textOverlay.active||flow.working)return;
    if(!wholePathMode())activateSelectionTool();
    if(invokeGroup("leave",target))canvas.focus({preventScroll:true});
  }}:undefined);
}
let showSelectionActions=false;
bindSelectionCommands();
function bindSelectionCommands(){
  for(const action of Object.keys(selectionCommands) as (keyof typeof selectionCommands)[]){
    ui.on("selection-"+action,"click",()=>{
      if(!showSelectionActions||lockControlsBusy()||textOverlay.active)return;
      if(action==="lock"||action==="unlock")changeObjectLocks(action==="lock");
      else invokeGroup(action);
      canvas.focus({preventScroll:true});
    });
  }
}
function updateSelectionActions(){
  const count=editor.selectedIds.length,locked=editor.lockedSelectionCount;
  const topics=editor.selectedTopics.size>0;
  showSelectionActions=(count>1||!!locked||!!editor.selectedGroup||!!editor.editingGroup)&&(!topics||editor.canGroup)&&
    wholePathMode()&&!editor.busy&&!reopening&&!outlineEditor.active&&!downstream.scope&&!tables.range&&(!desktop||!localSelection());
  if(!showSelectionActions){selectionActions.hidden=true;return;}
  const groups=availableGroupActions();
  for(const [key,caption] of Object.entries(selectionCommands)){
    const label=key==="group"?groupLabel("group"):caption;
    const visible=key==="lock"?!topics&&locked<count:key==="unlock"?!topics&&locked>0:groups.includes(key as GroupAction);
    const binding=key==="unlock"?(locked===count?"lock":undefined):key==="leave"?"cancel":key;
    const shortcut=binding&&shortcutLabel(binding);
    ui.patch("selection-"+key,{hidden:!visible,title:label,"aria-label":label,shortcut:!!shortcut});
  }
}
const auxiliaryProperties:Array<()=>void>=[];
function releaseProperties(){
  animations.releasePanel();
  inspectorDraft?.dispose();inspectorDraft=undefined;
  for(const release of auxiliaryProperties.splice(0))release();
}
function mindPanelView(){return !desktop&&ui.mindOutline.read()?.body?"outline":"canvas";}
let outlinePropertiesPending=false;
bindPanelSession();
function bindPanelSession(){
  if(panelUI){
    viewport.addEventListener("desktop-panels-change",()=>{
      const expanded=panelUI.visible("properties");
      formatBar.inspectorOpen=expanded&&!componentOwned;
      ui.patch("toggle-mind-properties",{"aria-expanded":expanded});
      ui.patch("tool-interactions",{"aria-expanded":panelUI.visible("components")});
      invalidate();
    },{signal:lifetime.signal});
    panelUI.observe();
  }
}
function onlySelfEditingCards(){
  return editor.selectedIds.length>0&&editor.selectedIds.every(id=>{
    const item=editor.doc.objects[id];
    return isCard(item)&&(item.content.kind==="tier"||item.content.kind==="calculator"||item.content.kind==="todo");
  });
}
function syncMindPanel(){
  const view=mindPanelView();
  // Keep the user's panel preference while making room for the on-canvas input.
  compactTextEditing=desktop&&compactMindPanel.matches&&(textOverlay.active||!!activeNote());
  const available=mindPanelAvailable&&!selectionToolsPaused&&!compactTextEditing;
  const componentAvailable=componentOwned&&!!componentInspector&&!selectionToolsPaused&&!compactTextEditing;
  const autoOpen=view==="canvas"&&!compactMindPanel.matches&&!practice?.visible;
  const open=(!lite()||!!editor.selection&&isWeb(editor.doc.objects[editor.selection]))&&available&&(zen?zenProperties:mindPanelPreference[view]??autoOpen);
  if(open&&outlinePropertiesPending){updateSelectionControls();return;}
  if(mindPanel.hidden===open){
    if(desktop)formatBar.inspectorOpen=open&&(!panelUI||panelUI.visible("properties"));
    invalidate();
  }
  present(()=>{
    ui.patch("mind-quick-panel",{hidden:!open});
    ui.patch("toggle-mind-properties",{hidden:!available&&(!desktop||onlySelfEditingCards()),disabled:!available&&!componentAvailable,
      "aria-controls":componentOwned&&componentInspector?componentInspector.root.id:"mind-quick-panel",
      "aria-expanded":panelUI?panelUI.visible("properties"):open||!!(componentAvailable&&componentInspector?.visible())});
  });
  if(panelUI){
    panelUI.control(componentAvailable&&componentInspector?.visible()?componentInspector.root:undefined);
    panelUI.sync();
  }
}
function openMindPanel(){
  if(lite()&&!(editor.selection&&isWeb(editor.doc.objects[editor.selection])))return false;
  if(zen&&componentOwned)return false;
  if(componentOwned&&componentInspector&&!selectionToolsPaused&&!compactTextEditing){
    componentInspector.open();return true;
  }
  if(!mindPanelAvailable||selectionToolsPaused||compactTextEditing)return false;
  // Committing standalone text rebuilds the property controls. Focus the new ones.
  if(desktopProperties&&textFormatDraft){
    textOverlay.finishOutside(null);
    if(!mindPanelAvailable)return false;
  }
  panelUI?.select("properties");
  if(zen)zenProperties=true;
  else mindPanelPreference[mindPanelView()]=true;
  syncMindPanel();
  if(desktopProperties)desktopProperties.focus();
  else (mindPanelFields.querySelector<HTMLElement>("summary")??required("close-mind-properties")).focus({preventScroll:true});
  return true;
}
function restorePanelFocus(){
  if(outlineEditor.active){outlineEditor.focus();return;}
  const toggle=root.querySelector<HTMLElement>("#toggle-mind-properties");
  (toggle?.getClientRects().length?toggle:canvas).focus({preventScroll:true});
}
function closeMindPanel(restoreFocus=true){
  if(panelUI&&!panelUI.visible("properties"))return false;
  panelUI?.close("properties");
  if(zen){
    if(!zenProperties)return false;
    zenProperties=false;syncMindPanel();
    if(restoreFocus)canvas.focus({preventScroll:true});
    return true;
  }
  if(componentOwned&&componentInspector?.visible()){
    componentInspector.close();
    if(restoreFocus)restorePanelFocus();
    return true;
  }
  if(mindPanel.hidden)return false;
  desktopProperties?.leaveDetail();
  mindPanelPreference[mindPanelView()]=false;syncMindPanel();
  if(restoreFocus)restorePanelFocus();
  return true;
}
bindMindPanel();
function bindMindPanel(){
  ui.on("toggle-mind-properties","click",()=>{if(!closeMindPanel())openMindPanel();});
  ui.on("close-mind-properties","click",()=>closeMindPanel());
  if(desktopShell){
    ui.on("property-lock","click",()=>{if(!localSelection())changeObjectLocks(!editor.selectionLocked);});
    ui.on("property-parent","click",()=>{
      if(editor.selectionLocked||editor.busy||textOverlay.active||reopening)return;
      const topic=singleTopicSelection();
      if(tables.range)tables.select();
      else if(ganttSelection.current)selectGanttChart();
      else if(desktopProperties?.detail)desktopProperties.leaveDetail();
      else if(topic){exitMind();editor.select(topic.mapId);refreshMind();}
      else if(flow.selectedWaypoint){flow.cancel();updateChrome();invalidate();}
      else if(paths.mode==="anchors")endPath(false);
      if(outlineEditor.active)outlineEditor.focus();else canvas.focus({preventScroll:true});
    });
  }
  listen(compactMindPanel,"change",syncMindPanel);
}
listen(mindPanel,"keydown",event=>{
  if(event.key==="Escape"&&!event.defaultPrevented&&!event.isComposing&&event.keyCode!==229&&closeMindPanel())event.preventDefault();
});
function showMindPanel(form:HTMLElement,sections:readonly {key:string;label:string;parts:HTMLElement[]}[],caption:string,context:string,defaultSection?:string){
  const same=mindPanelFields.dataset.context===context,scroll=same?mindPanelFields.scrollTop:0;
  const focused=document.activeElement instanceof HTMLElement&&mindPanelFields.contains(document.activeElement)?document.activeElement:undefined;
  const open=new Map(same?Array.from(mindPanelFields.querySelectorAll<HTMLDetailsElement>(".mind-panel-section"),d=>[d.dataset.section,d.open] as const):[]);
  if(same)restoreMindGroups(mindPanelFields,form);
  mindPanelFields.dataset.context=context;
  const ordered=defaultSection==="structure"?[...sections].sort((a,b)=>Number(b.key==="structure")-Number(a.key==="structure")):sections;
  for(const section of ordered){
    const group=document.createElement("details"),summary=document.createElement("summary");
    group.className="mind-panel-section";group.dataset.section=section.key;
    group.open=open.get(section.key)??section.key===defaultSection;
    summary.textContent=section.label;
    group.append(summary,...section.parts);form.append(group);
  }
  mindPanelFields.replaceChildren(form);
  mindPanelAvailable=true;ui.patch("mind-panel-topic",{caption,title:caption});syncMindPanel();
  mindPanelFields.scrollTop=scroll;
  if(focused)matchingControl(mindPanelFields,focused)?.focus({preventScroll:true});
}
// A canvas ID identifies the owner, not the currently editable part.
function selectGanttChart(){
  ganttSelection.clear();updateSelectionControls();updateChrome();invalidate();
}
function localSelection(includePanel=true){
  return !!(includePanel&&desktopProperties?.detail||tables.range||ganttSelection.current||editor.selectedTopics.size||singleTopicSelection()||dayEditor.active||
    flow.selectedWaypoint||paths.mode==="anchors"||activeNote()||textOverlay.active);
}
let mountedEditingTarget="";
// Editors save on pointerdown, but most canvas picks resolve on pointerup. Keep
// the outgoing detail visible while its owner would otherwise briefly reappear.
let propertyPress:{id:number;selection:readonly string[];detail:boolean;pending:boolean;clearDay?:()=>void}|undefined;
function endPropertyPress(refresh=true){
  const press=propertyPress;
  if(!press)return;
  propertyPress=undefined;
  press.clearDay?.();
  if(refresh&&press.selection===editor.selectedIds){
    if(press.detail)desktopProperties?.leaveDetail();
    if(press.pending)updateSelectionControls();
  }
}
listen(window,"pointerdown",event=>{
  if(!desktop||event.button!==0||space)return;
  if(event.target!==canvas&&!(event.target instanceof Element&&event.target.closest(".mc-widget,.element-note-bubble")))return;
  endPropertyPress();
  const detail=event.target===canvas&&!dragAlt(event)&&!!desktopProperties?.detail;
  if(event.isPrimary&&(mountedEditingTarget||detail)&&!editor.busy&&editor.tool==="select")
    propertyPress={id:event.pointerId,selection:editor.selectedIds,detail,pending:false};
},true);
for(const type of ["pointerup","pointercancel","lostpointercapture"] as const)listen(window,type,event=>{
  if(propertyPress?.id===event.pointerId)endPropertyPress();
});
function editingTarget(){
  const day=dayEditor.target,pin=flow.selectedWaypoint;
  if(day)return day.entry?"event":"date";
  if(ganttSelection.current)return "task";
  if(activeNote())return "note";
  if(textOverlay.active)return "content";
  if(pin)return "pin:"+pin.index;
  if(paths.mode==="anchors")return "segment:"+paths.segment+":"+paths.part+":"+paths.inserting+":"+paths.curved+":"+paths.segmentCount+":"+paths.vertex;
  return "";
}
function syncEditingTarget(){
  if(desktop&&mountedEditingTarget!==editingTarget())updateSelectionControls();
}
function propertyTarget():PropertyTarget{
  const item=editor.selectedIds.length===1&&editor.selection?editor.doc.objects[editor.selection]:undefined;
  const batch=editor.selectedElementCount>1,topics=batch&&editor.selectedTopics.size&&editor.selectedIds.every(id=>editor.doc.objects[id].kind==="mindmap");
  return detailTarget()??textOrChartTarget()??selectionTarget();

  function detailTarget():PropertyTarget|undefined{
    const day=dayEditor.target,pin=flow.selectedWaypoint;
    if(item&&day?.id===item.id)return {part:day.entry?"event":"date",title:day.entry?tr("日程"):tr("日期"),caption:day.day,icon:"calendar"};
    if(activeNote())return {part:"note",title:tr("备注"),caption:activeNote()!.entry.name,icon:"edit"};
    if(item?.kind==="table")return tableTarget(item,tables.range,tables.axis);
    if(desktopProperties?.detail&&item?.kind==="connector")return {part:"content",
      title:desktopProperties.detail==="label"?tr("连线标签"):tr("端点与拐点"),icon:"connect",caption:title(item),parent:tr("选择连线")};
    if(desktopProperties?.detail&&item?.kind==="shape")return {part:"content",title:tr("节点文字"),
      icon:"text",caption:title(item),parent:tr("选择节点")};
    if(topics)return {part:"topics",title:tr("主题选区"),icon:"topic-branch",caption:editor.selectedElementCount+tr(" 个主题")};
    if(!batch&&item?.kind==="mindmap")return mindTarget(item,focusedMapTopic(item)?.topicId,desktopProperties?.mindScope==="structure");
    if(pin)return {part:"waypoint",title:tr("手动拐点"),caption:(pin.index+1)+" / "+pin.line.waypoints.length,icon:"point",parent:tr("选择连线")};
    if(item?.kind==="path"&&paths.mode==="anchors"&&paths.vertex!==undefined)return {part:"vertex",title:tr("路径顶点"),icon:"point",
      caption:(paths.vertex+1)+" / "+item.vertices.length,parent:tr("选择路径")};
    if(item?.kind==="path"&&paths.mode==="anchors")return {part:"segment",title:tr("路径线段"),icon:"path",
      caption:(paths.segment+1)+" / "+paths.segmentCount,parent:tr("选择路径")};
  }

  function textOrChartTarget():PropertyTarget|undefined{
    if(item&&textOverlay.active)return {part:"content",title:isCard(item)?item.content.kind==="calculator"?tr("计算卡片算式"):item.content.kind==="sticky"?tr("便签文字"):tr("文档文字"):
      item.kind==="shape"?tr("节点文字"):tr("文字"),caption:title(item),icon:"text"};
    if(item?.kind==="timer")return {title:tr("计时器"),caption:item.mode==="countdown"?tr("倒计时"):tr("正计时"),icon:"timer"};
    if(item?.kind==="calendar"){
      const [year,month]=item.month.split("-");
      return {title:tr("日历"),caption:language()==="en"?item.month:Number(year)+" 年 "+Number(month)+" 月",icon:"calendar"};
    }
    if(isChart(item)&&ganttSelection.current){
      const {task}=ganttSelection.current;
      return {part:"task",title:task.date&&!task.endDate?tr("里程碑"):tr("甘特图任务"),caption:task.name||tr("未命名"),
        icon:"event",parent:tr("选择甘特图")};
    }
    if(isWeb(item))return {title:tr("Web 组件"),caption:item.name,icon:"file"};
    if(isChart(item))return {title:tr("甘特图"),caption:item.kind==="gantt"?item.title:item.label,icon:"gantt"};
  }

  function selectionTarget():PropertyTarget{
    const kind=editor.selectedGroup?tr("分组"):!item||batch?tr("选区"):isComponent(item)?tr("组件"):isCard(item)?item.content.kind==="tier"?tr("分档榜单"):item.content.kind==="todo"?tr("待办清单"):item.content.kind==="calculator"?tr("计算卡片"):item.content.kind==="sticky"?tr("便签"):tr("文档"):names[item.kind];
    const caption=batch?editor.selectedElementCount+tr(" 个元素"):
      item?.kind==="path"?(item.closed?tr("闭合"):tr("开放"))+tr("路径 · ")+item.vertices.length+tr(" 个顶点"):
      item?.kind==="image"?item.width+" × "+item.height:item?title(item):"";
    return {title:kind+tr("属性"),caption,icon:propertyIcon(batch?undefined:item)};
  }
}
function syncPropertyHeading(){
  const {part,title:heading,icon,caption,parent}=propertyTarget();
  mindPanel.dataset.part=part??"object";
  ui.patch("property-icon",{href:"#glyph-"+icon});
  ui.patch("mind-panel-title",{caption:heading});
  ui.patch("mind-panel-topic",{caption,title:caption,hidden:!caption||caption===heading});
  ui.patch("property-parent",{hidden:!parent||editor.selectionLocked,caption:parent??""});
}
function centerPropertySelection(){
  const bounds=projector.selectedBounds(editor.selectedIds,displayPatch());
  if(!bounds||editor.busy)return;
  const a=worldToScreen(bounds.min,editor.camera),b=worldToScreen(bounds.max,editor.camera);
  editor.pan({x:unobstructedCenter()-(a.x+b.x)/2,y:(height-76-a.y-b.y)/2});
}
function updateSelectionControls(change?:ChangeSet) {
  const target=editingTarget();
  if(deferPropertyRefresh())return;
  outlinePropertiesPending=false;
  mountedEditingTarget=target;
  preservePropertyFocus();
  creation.syncSelection();
  releaseProperties();resetPropertyPanel(editor);
  mindPanel.removeAttribute("data-day");
  imageOptions=undefined;
  updateLayers(change);
  if(ownsSelectionControls())return;
  const item = editor.selectedIds.length===1 && editor.selection ? objectById(editor.doc,editor.selection) : undefined;
  const sections:{key:string;label:string;parts:HTMLElement[]}[]=[],direct:HTMLElement[]=[];
  const inside=node("div",undefined,"object-field-pages");
  auxiliaryProperties.push(bindPropertyForm(editor,inside));
  const local=localSelection(false),range=tables.range;
  let owner=JSON.stringify([editor.selectedIds,mountedEditingTarget,range,tables.axis]);
  const add=(key:string,label:string,...parts:HTMLElement[])=>{
    const valid=parts.filter(Boolean);if(valid.length)sections.push({key,label,parts:valid});
  };
  const enabled=()=>!reopening&&!textOverlay.active&&!ink.drawing&&!flow.working&&tables.range===range&&!dayEditor.active&&!activeNote();
  const shortcut=(glyph:string,label:string,action:()=>void)=>{
    // Move the portal container into the toolbar, never the React-owned button itself.
    const host=node("span");
    const button=actionButton(host,inside,label,()=>{
      if(enabled()&&!editor.busy&&item&&editor.selection===item.id)action();
    },{glyph});
    direct.push(host);
    return button;
  };
  if(showLiteProperties())return;
  let font:ReturnType<typeof selectionFont>;
  const batchTopics=editor.selectedElementCount>1&&editor.selectedIds.every(id=>editor.doc.objects[id]?.kind==="mindmap")?
    new Map(editor.selectedIds.map(id=>[id,[...(editor.selectedTopics.get(id)??Object.keys((editor.doc.objects[id] as MindMap).topics))]])):undefined;
  const nodeIds=selectedNodeIds();
  if(!showEditingOrNodeFields()&&!showBatchFields()&&item&&!editor.selectionLocked){
    showObjectFields(item);
    if(inspectorDraft&&!inside.contains(inspectorDraft.form))inside.append(inspectorDraft.form);
  }

  function showObjectFields(item:BoardObject){
    if(showCardAndTableFields(item)||showShapeFields(item)||showMediaFields(item))return;
    if(showLineFields(item)||showAnchorFields(item))return;
    showPathTextOrMindFields(item);
  }

  function showEditingOrNodeFields(){
    if(desktop&&item&&(dayEditor.active||activeNote())){
      const info=node("div",dayEditor.active?tr("正在编辑日程"):tr("正在编辑备注"),"property-message");
      if(activeNote())info.append(node("p",activeNote()!.entry.readOnly?chromeText.noteReadOnly:
        chromeText.noteLine+(shortcuts().apple?"⌘":"Ctrl")+chromeText.noteSave));
      inside.append(info);add("editing",tr("内容"),info);
      mindPanel.toggleAttribute("data-day",!!dayEditor.target?.docked);
    }else if(nodeIds.length){
      const mixed=nodeIds.length!==editor.selectedIds.length;
      const appearance=nodeAppearance(editor,nodeIds,enabled);
      if(item?.kind==="shape")animations.properties(appearance.form,item.id,item.assetId,vault);
      if(!textOverlay.active){inside.append(appearance.form);add("outline",mixed?tr("节点外观"):tr("外观"),appearance.form);}
      if(!textOverlay.active&&item?.kind==="shape"){
        shortcut("edit",tr("编辑文字"),()=>startFlowLabel(editor.doc.objects[item.id] as ShapeObject));
        shortcut("connect",tr("连接"),()=>setFlowMode("connect"));
      }
      const label=nodeForm(item?.kind==="shape"?item:undefined,inside,nodeIds);
      add("label",tr("节点文字"),label.block);inside.append(label.block);
      inspectorDraft={...appearance,syncTheme:()=>label.live.sync()};
      if(mixed){
        const shared=selectionProperties(editor,enabled,undefined,true,activeTheme);
        auxiliaryProperties.push(shared.dispose);
        add("common",tr("共同描边"),shared.form);inside.append(shared.form);
      }
    }else return false;
    return true;
  }

  function showBatchFields(){
    if(!editor.selectionLocked&&(batchTopics||editor.selectedIds.length>1)){
      if(batchTopics)owner=JSON.stringify(editor.selectedIds.map(id=>[id,[...(editor.selectedTopics.get(id)??[])]]));
      const properties=selectionProperties(editor,()=>enabled()&&!lockControlsBusy(),batchTopics,desktop,activeTheme);
      if(desktop&&batchTopics)font=mindInspectorFont(editor,properties);
      inspectorDraft=properties;inside.append(inspectorDraft.form);
      for(const group of Array.from(inspectorDraft.form.children) as HTMLElement[]){
        const title=group.children[0]?.textContent??tr("共同外观");add(title,title,group);
      }
    }else return false;
    return true;
  }

  function showCardAndTableFields(item:BoardObject){
    if(isCard(item)||item.kind==="table"){
      if(desktop){
        const live=liveProperties(editor,node("form",undefined,"transform"),enabled);
        const appearance=contentAppearance(editor,item,live,tables,activeTheme,!!textOverlay.active);
        inspectorDraft={...live,syncTheme:appearance.syncTheme,syncDraft:appearance.syncDraft};
        add("appearance",tr("外观"),...appearance.parts);
        if(item.kind==="table"&&!textOverlay.active){
          const commands=tableStructure(item,live,tables);
          if(range&&!tables.axis)sections[0].parts.push(...commands);
          else add("structure",tables.axis==="row"?tr("行操作"):tables.axis==="col"?tr("列操作"):tr("行列"),...commands);
          shortcut("edit",tr("编辑单元格"),()=>tables.startEdit());
          if(tables.range)shortcut("table",tr("选择整表"),()=>{tables.select();canvas.focus({preventScroll:true});});
        }else if(item.kind!=="table"&&!textOverlay.active)shortcut("edit",isTierCard(item)?tr("分档设置"):item.content.kind==="sticky"?tr("编辑便签"):tr("编辑文档"),()=>{
          const value=editor.doc.objects[item.id];if(isCard(value))startCard(value);
        });
      }
    }else if(isChart(item)&&ganttSelection.current){
      const {ref}=ganttSelection.current;
      const details=taskProperties(inside,ganttSelection,()=>expandChart(item),ref?()=>locateInteraction(ref.id,ref.topicId):undefined);
      inside.append(details);add("task",tr("甘特图任务"),details);
    }else if(isChart(item)){
      inspectorDraft=ganttProperties(editor,item,enabled,()=>openInteractions(false,"gantt-settings",item.id),()=>expandChart(item));
      add("gantt",tr("甘特图"),inspectorDraft.form);
      shortcut("edit",tr("展开甘特图"),()=>expandChart(item));
    }else return false;
    return true;
  }

  function showShapeFields(item:BoardObject){
    if(item.kind==="timer"&&timers){
      inspectorDraft=timerProperties(editor,item,enabled,timers.state);
      add("timer",tr("计时设置"),inspectorDraft.form);
    }else if(item.kind==="calendar"){
      inspectorDraft=calendarProperties(editor,item,enabled);
      add("calendar",tr("日历"),inspectorDraft.form);
      shortcut("calendar",tr("编辑日程"),()=>openCalendarDay(item.id));
    }else if(item.kind==="section"){
      inspectorDraft=sectionProperties(editor,item,enabled);
      add("section",tr("区域框"),inspectorDraft.form);
    }else if(item.kind==="shape"){
      inspectorDraft=shapeProperties(editor,item,enabled);
      const label=nodeForm(item,inside).block;
      add("outline",tr("外观"),inspectorDraft.form);add("label",tr("节点文字"),label);inside.append(label);
    }else return false;
    return true;
  }

  function showMediaFields(item:BoardObject){
    if(item.kind==="image"){
      const image=imageProperties(editor,item,enabled,desktop);inspectorDraft=image;
      imageOptions=image.options;
      if(desktop){
        animations.properties(image.form,item.id,item.assetId,vault);
        add("image",tr("图片属性"),image.form);
        const ratio=shortcut("ratio",tr("锁定比例"),image.options.toggleRatio);
        shortcut("undo",tr("恢复原始比例"),image.options.restoreRatio);
        const shadow=shortcut("shadow",tr("阴影"),image.options.toggleShadow);
        shortcut("rotate",tr("旋转 90°"),image.options.rotate);
        image.watch(()=>{
          const value=editor.doc.objects[item.id] as ImageObject;
          ratio.setAttribute("aria-pressed",String(value.lockAspect!==false));
          shadow.setAttribute("aria-pressed",String(value.shadow!==false));
        });
      }
    }else if(isWeb(item)){
      const generation=editor.generation;
      const fields=webProperties(item,{allowFiles:!webJoin,vault:()=>vault,notify:showCanvasNotice,
        editSource:source=>void openWebSource(root,editor,lifetime.signal,source),
        save:draft=>{
          if(!enabled()||editor.selection!==item.id||!putWeb(draft,item,generation))
            throw new Error(tr("画板或组件已变化，请重新选择。"));
        },
        program:!lite()&&editor.programmingEnabled?{
          number:scriptObjects(editor.doc).identify({id:item.id})!.id,
          open:()=>openInteractions(false,"automation",item.id)
        }:undefined,
        play:()=>webPages.show(item,"play"),home:()=>webPages.show(item,"reload")});
      add("web",tr("Web 组件"),fields);inside.append(fields);
    }else if(item.kind==="attachment"){
      const actions=node("div",undefined,"object-utilities"),asset=item.assetId&&editor.doc.assets[item.assetId];
      if(item.reference){
        const label=node("span",sourceLabel(item));
        label.dataset.fileSource=item.id;label.style.overflowWrap="anywhere";label.style.userSelect="text";
        actions.append(label);
      }else if(asset&&!isImageAsset(asset))actions.append(node("span",attachmentSizeLabel(asset.byteLength)));
      for(const {label,run} of attachmentCommands(item))actionButton(actions,inside,label,run);
      if(previewFormat(item.name)==="mgcanvas")actionButton(actions,inside,tr("只读预览"),()=>previewProject(item.id));
      if(!webJoin)actionButton(actions,inside,tr("下载附件"),()=>downloadAttachment(item.id));
      add("attachment",tr("附件"),actions);inside.append(actions);
    }else return false;
    return true;
  }

  function showLineFields(item:BoardObject){
    if(desktop&&item.kind==="connector"&&flow.selectedWaypoint){
      const {index}=flow.selectedWaypoint;
      const live=liveProperties(editor,node("form",undefined,"transform"),()=>enabled()&&flow.selectedWaypoint?.index===index);
      const grid=node("div",undefined,"transform-fields");
      live.form.append(grid);
      waypointCoordinates(grid,live,item.id,index);
      actionButton(live.form,inside,tr("删除此拐点"),()=>{if(live.current())flow.removeSelectedWaypoint();}).dataset.action="delete";
      inspectorDraft=live;add("pin",tr("手动拐点"),live.form);
    }else if(item.kind==="connector"){
      const properties=connectorProperties(editor,item,enabled,desktop);
      inspectorDraft=properties;
      const [label,style]=Array.from(inspectorDraft.form.children) as HTMLElement[],ends=connectorActions(item,inside,properties);
      add("line",tr("连线样式"),style);add("label",tr("标签"),label);add("ends",tr("端点与折点"),ends);inside.append(ends);
      if(desktop){
        shortcut("edit",tr("编辑标签"),()=>formatBar.openObjectSection("label"));
        const point=shortcut("point",tr("添加拐点"),()=>addWaypoint(editor,item.id));
        properties.watch(()=>{point.parentElement!.hidden=(editor.doc.objects[item.id] as Connector).routing==="straight";});
      }
    }else if(item.kind==="ink"&&!ink.drawing){
      inspectorDraft=inkProperties(editor,item,enabled,desktop);
      add("ink",tr("笔迹样式"),inspectorDraft.form);
    }else return false;
    return true;
  }

  function showAnchorFields(item:BoardObject){
    if(desktop&&item.kind==="path"&&paths.mode==="anchors"&&paths.vertex!==undefined){
      const index=paths.vertex;
      const live=liveProperties(editor,node("form",undefined,"transform"),()=>enabled()&&paths.vertex===index&&!paths.pointer);
      const grid=node("div",undefined,"transform-fields");
      live.form.append(grid);
      for(const axis of ["x","y"] as const){
        const read=(d:BoardDocument)=>{
          const path=d.objects[item.id] as VectorPath;
          return path.at[axis]+path.vertices[index][axis];
        };
        live.number(grid,"vertex-"+axis,tr("顶点")+" "+axis.toUpperCase(),read,
          (d,n)=>withPathVertex(d.objects[item.id] as VectorPath,index,{x:0,y:0,[axis]:n-read(d)}),undefined,undefined,true);
      }
      const done=()=>{canvas.focus({preventScroll:true});refreshPath();};
      actionButton(live.form,inside,tr("返回线段"),()=>{if(live.current()){paths.choose(paths.segment);done();}});
      const remove=actionButton(live.form,inside,tr("删除此顶点"),()=>{
        if(live.current()&&paths.removeVertex())done();
      },{disabled:item.vertices.length<=(item.closed?3:2),
        title:item.closed||index>0&&index+1<item.vertices.length?tr("删除此顶点")+" · "+tr("删除后用直线连接相邻顶点"):undefined});
      remove.dataset.action="delete";
      inspectorDraft=live;add("vertex",tr("路径顶点"),live.form);
    }else if(desktop&&item.kind==="path"&&paths.mode==="anchors"){
      const block=node("div",undefined,"standalone-actions path-segment-actions");
      const command=(label:string,action:()=>void,disabled=false)=>actionButton(block,inside,label,()=>{
        if(!enabled()||paths.mode!=="anchors"||editor.selection!==item.id||paths.pointer||!inside.contains(block))return;
        action();canvas.focus({preventScroll:true});refreshPath();
      },{disabled});
      command(tr("上一段"),()=>paths.choose(paths.segment-1),paths.segment===0);
      command(tr("下一段"),()=>paths.choose(paths.segment+1),paths.segment+1===paths.segmentCount);
      if(paths.inserting){
        command(tr("在中点插入顶点"),()=>paths.insertMidpoint());
        command(tr("取消插入"),()=>paths.stopInsert());
      }else{
        command(paths.curved?tr("转为直线"):tr("转为曲线"),()=>paths.toggle());
        command(tr("插入顶点"),()=>paths.armInsert(),!paths.canInsert);
        command(tr("选择起点"),()=>paths.selectVertex(paths.segment));
        command(tr("选择终点"),()=>paths.selectVertex((paths.segment+1)%item.vertices.length));
        if(paths.curved){
          block.append(node("h3",tr("重叠时选择拖动目标")));
          for(const [part,label] of [["auto",tr("自动选点")],["vertex",tr("顶点")],["out",tr("起点柄")],["in",tr("终点柄")]] as const)
            command(label,()=>{paths.part=part;}).setAttribute("aria-pressed",String(paths.part===part));
        }
      }
      inside.append(block);add("segment",tr("路径线段"),block);
    }else return false;
    return true;
  }

  function showPathTextOrMindFields(item:BoardObject){
    if(item.kind==="path"){
      const canStyle=()=>!reopening&&(wholePathMode()||paths.mode==="anchors"&&!paths.pointer&&!paths.inserting);
      inspectorDraft=pathInspector(editor,item,wholePathMode,canStyle,()=>{const current=editor.doc.objects[item.id];if(current?.kind==="path")beginPathMode(current);},desktop);
      const [style,vertices]=Array.from(inspectorDraft.form.children) as HTMLElement[];
      add("path",tr("路径样式"),style);direct.push(vertices);
    }else if(item.kind==="text"){
      if(desktop)shortcut("edit",tr("编辑文字"),()=>{
        const value=editor.doc.objects[item.id];if(value.kind==="text")startText(value);
      });
      inspectorDraft=textProperties(editor,item,enabled,activeTheme,desktop);
      add("appearance",tr("完整文字属性"),inspectorDraft.form);
    }else if(item.kind==="mindmap"&&(editor.selectedTopics.get(item.id)?.size??0)<2){
      const selected=focusedMapTopic(item),row=selected?topicBox(mind.displayMap(item),selected.topicId):undefined;
      owner=JSON.stringify([item.id,selected?.topicId??null]);
      const properties=mindProperties(editor,item,selected,row,activeTheme,
        ()=>focusedMapTopic(item)?.topicId===selected?.topicId&&!lockControlsBusy()&&!mindDraft,
        {desktopScopes:desktop,editing:!!textOverlay.active,
          outlineMode:outlinePanelMode(ui.mindOutline.read()?.body),
          note:ref=>openElementNotes({objectId:ref.mapId,topicId:ref.topicId}),
          picture:(parent,ref)=>pictureActions(parent,inside,{kind:"topic",id:ref.mapId,topicId:ref.topicId}),
          focus:enterMind,rename:ref=>{enterMind(ref);requestTopic();},remove:deleteFocusedTopic,pasteOutline:openMindOutline,complete:changeTopicCompletion,
          add:(ref,relation)=>{enterMind(ref);requestTopic(relation);},
          reveal:revealMindTopic,revealLayout:revealMindLayout,
          copyMarkdown:ref=>void copyAsMarkdown(ref.mapId,ref.topicId),toMarkdown:id=>convertMarkdownObject(id,"markdown"),
          selectMap:ref=>{
            exitMind();editor.select(ref.mapId);
            if(outlineEditor.active)outlineEditor.focus();else canvas.focus({preventScroll:true});
          }});
      if(desktop)font=mindInspectorFont(editor,properties,selected?.topicId);
      inspectorDraft=properties;sections.push(...properties.sections);
    }else return false;
    return true;
  }
  const selectedWireframe=wireframeInfo(editor.doc,editor.selectedGroup);
  addGroupActions();
  if(needsFontFields())addFontFields();
  const pages=buildPropertyPages();
  const hasDesktopFields=desktopProperties&&pages.some(section=>section.parts.some(part=>!part.hidden));
  if(!mountDesktopProperties())mountCompactProperties();

  function mountDesktopProperties(){
    if(desktopProperties&&hasDesktopFields){
      const focused=document.activeElement instanceof HTMLElement&&mindPanel.contains(document.activeElement)?document.activeElement:undefined;
      const map=item?.kind==="mindmap"&&!batchTopics?item:undefined;
      const topic=map&&focusedMapTopic(map);
      const whole=!local;
      const locked=editor.selectionLocked,lockLabel=locked?tr("解锁选区"):tr("锁定选区");
      ui.patch("property-lock",{hidden:!whole,title:lockLabel,"aria-label":lockLabel,"aria-pressed":locked});
      ui.patch("property-lock-icon",{href:locked?"#glyph-lock":"#glyph-unlock"});
      const geometry=whole&&!locked?
        geometryProperties(editor,()=>enabled()&&!localSelection()&&!lockControlsBusy()&&!mindDraft,centerPropertySelection,"property",imageOptions?.toggleRatio):undefined;
      if(geometry)auxiliaryProperties.push(geometry.dispose);
      desktopProperties.mount(owner,inside,pages,{mind:!!map,initial:tables.axis?"structure":map&&!topic?"map":undefined,onScopeChange:scope=>{
        if(map)font?.setScope(scope);
        ui.patch("property-lock",{hidden:!whole||!!desktopProperties?.detail});
        syncPropertyHeading();invalidate();
      },geometry});
      syncPropertyHeading();
      mindPanelAvailable=true;syncMindPanel();
      if(focused&&!dayEditor.active)matchingControl(mindPanel,focused)?.focus({preventScroll:true});
      return true;
    }
    return false;
  }

  function mountCompactProperties(){
    if(isWeb(item)&&!editor.selectionLocked&&pages.some(p=>p.key==="web")){
      showMindPanel(inside,pages,item.name,item.id,"web");
      ui.patch("mind-panel-title",{caption:tr("Web 组件")});
      sections.length=0;
    }else if(item?.kind==="mindmap"&&inspectorDraft&&!editor.selectionLocked&&
      (mindPanelView()==="outline"||!batchTopics&&(focusedMapTopic(item)?.topicId??item.rootId)===item.rootId)){
      const focused=focusedMapTopic(item),range=Boolean(batchTopics),topic=item.topics[focused?.topicId??item.rootId];
      const context=range?"range":topic.id===item.rootId?"root":"topic";
      const caption=range?editor.selectedElementCount+tr(" 个主题"):topic.text.replace(/\s+/gu," ").trim()||tr("未命名主题");
      const defaultSection=range?sections[0]?.key:context==="root"?"layout":"structure";
      showMindPanel(inspectorDraft.form,sections,caption,item.id+":"+context,defaultSection);
      sections.length=0;
    }else if(mindPanelAvailable){
      mindPanelAvailable=false;
      desktopProperties?.clear();
      mindPanelFields.replaceChildren();delete mindPanelFields.dataset.context;syncMindPanel();
    }
  }
  updateFormatControls();

  function deferPropertyRefresh():boolean{
    if(propertyPress){
      // Saving a dirty field can publish the document before the editor closes.
      if(propertyPress.selection===editor.selectedIds&&(!target||target===mountedEditingTarget)&&!editor.preview&&!editor.marquee){
        propertyPress.pending=true;return true;
      }
      endPropertyPress(false);
    }
    return false;
  }

  function preservePropertyFocus(){
    // Rebuilding a layout must not send the next arrow or Enter to the canvas
    // while the user is still choosing a structure with the keyboard.
    const previousControl=document.activeElement;
    if(previousControl?.closest(".mind-style")&&previousControl.matches("input[type=radio],select,button")){
      const owner=editor.selection,generation=editor.generation;
      const chosen=previousControl instanceof HTMLSelectElement&&previousControl.name?
        'select[name="'+CSS.escape(previousControl.name)+'"]':
        desktop&&mindPanelFields.contains(previousControl)&&previousControl instanceof HTMLInputElement&&previousControl.name?
          'input[type=radio][name="'+CSS.escape(previousControl.name)+'"]:checked':undefined;
      queueMicrotask(()=>{
        if(previousControl.isConnected||document.activeElement!==document.body||textOverlay.active||outlineEditor.active||
          lifetime.signal.aborted||generation!==editor.generation)return;
        const replacement=chosen&&owner===editor.selection&&root.querySelector<HTMLElement>(".mind-style "+chosen);
        if(replacement&&replacement.getClientRects().length)replacement.focus({preventScroll:true});
        else canvas.focus({preventScroll:true});
      });
    }
  }

  function ownsSelectionControls():boolean{
    // Controls are stored as shapes, but their editor owns both single and
    // layout selections. Never create a second set of live property bindings.
    const hadComponents=componentOwned;
    componentOwned=editor.doc.schemaVersion>=9&&!!componentSelection(editor);
    if(hadComponents&&!componentOwned)componentInspector?.reset();
    // Calculators use their own header. Skip both the inspector and floating format actions.
    if(componentOwned||onlySelfEditingCards()){
      mindPanelAvailable=false;
      desktopProperties?.clear();
      mindPanelFields.replaceChildren();delete mindPanelFields.dataset.context;
      propertyContent.replaceChildren();
      formatBar.configure(JSON.stringify(editor.selectedIds),[],[],false);
      syncMindPanel();return true;
    }
    if(hadComponents)syncMindPanel();
    return false;
  }

  function showLiteProperties(){
    // Lite does not need to construct the full property forms for every
    // selection. Keep the image controls, which also own aspect-ratio behavior.
    if(lite()&&item?.kind!=="image"&&!isWeb(item)){
      const ids=editor.selectedIds;
      if(!textOverlay.active&&!editor.selectionLocked&&ids.length&&appearanceTargets(editor.doc,ids).every(id=>{
        const obj=editor.doc.objects[id];return !professionalObject(obj)&&canStyleOutline(obj);
      })){
        const buttonHost=node("span"),pattern=commonOutline(editor.doc,ids)==="dashed"?"solid":"dashed";
        actionButton(buttonHost,inside,pattern==="dashed"?tr("虚线"):tr("实线"),()=>{
          if(!enabled()||editor.busy||editor.selectedIds!==ids||editor.selectionLocked)return;
          const changed=planOutline(editor.doc,ids,pattern);
          if(changed?.size)editor.commitEdit({label:"修改线型",patches:Array.from(changed.values(),value=>({op:"putObject" as const,value}))},editor.generation);
        });
        direct.push(buttonHost);
      }
      if(!textOverlay.active&&item&&!editor.selectionLocked&&!professionalObject(item)){
        if(item.kind==="mindmap"){
          const form=node("form",undefined,"mind-style");
          const live=liveProperties(editor,form,()=>enabled()&&!mindDraft);
          auxiliaryProperties.push(live.dispose);
          inside.append(form);
          liteMindLayoutControls(editor,item,live,form,revealMindLayout);
          add("mind-density",tr("整图布局"),form);
        }else if(item.kind==="shape"&&!isCard(item)){
          shortcut("edit",tr("编辑文字"),()=>startFlowLabel(editor.doc.objects[item.id] as ShapeObject));
          const shapes=[["rect",tr("矩形")],["diamond",tr("菱形")],["triangle",tr("三角形")]] as const;
          for(const [shape,label] of shapes)if(item.shape!==shape)shortcut("",label,()=>{
            const current=editor.doc.objects[item.id];
            if(current?.kind==="shape"&&!isCard(current)&&!professionalObject(current)){
              editor.commitEdit({label:tr("修改图形"),patches:[{op:"putObject",value:{...current,shape}}]},editor.generation);
            }
          });
          shortcut("connect",tr("连接"),()=>setFlowMode("connect"));
        }else if(item.kind==="connector"){
          const change=(patch:Partial<Pick<Connector,"label"|"arrow">>)=>{
            const line=editor.doc.objects[item.id];
            if(enabled()&&line?.kind==="connector"&&!editor.isLocked(item.id)&&!professionalObject(line)){
              styleConnector(editor,item.id,{arrow:line.arrow,routing:line.routing,label:line.label,...patch});
            }
          };
          const host=node("span");
          const input=propertyWidget(host,{kind:"input",name:"connectorLabel",label:tr("连线标签"),
            placeholder:tr("连线标签"),className:"lite-line-label"},inside) as HTMLInputElement;
          input.value=item.label;
          auxiliaryProperties.push(limitTextInput(input,Math.max(item.label.length,MAX_LABEL_LENGTH)));
          input.onchange=()=>change({label:input.value});
          input.onkeydown=event=>{
            if(event.isComposing||event.keyCode===229)return;
            if(event.key==="Escape")input.value=item.label;
            else if(event.key!=="Enter")return;
            event.preventDefault();event.stopPropagation();canvas.focus({preventScroll:true});
          };
          direct.push(host);
          if(item.arrow==="start"||item.arrow==="end")
            shortcut("",tr("反向箭头"),()=>change({arrow:item.arrow==="start"?"end":"start"}));
          shortcut("",item.arrow==="none"?tr("添加箭头"):tr("去掉箭头"),()=>change({arrow:item.arrow==="none"?"end":"none"}));
        }
      }
      mindPanelAvailable=false;
      desktopProperties?.clear();mindPanelFields.replaceChildren();delete mindPanelFields.dataset.context;
      propertyContent.replaceChildren(...(sections.length?[inside]:[]));
      formatBar.configure(owner,sections,direct,sections.length>0);syncMindPanel();return true;
    }
    return false;
  }

  function selectedNodeIds(){
    // Marquee selections often include the connecting lines. Label edits still target only the nodes.
    return desktop&&!editor.selectionLocked&&editor.selectedIds.every(id=>{
      const value=editor.doc.objects[id];return value.kind==="connector"||value.kind==="shape"&&!isCard(value)&&!isComponentOrGantt(value);
    })?editor.selectedIds.filter(id=>editor.doc.objects[id].kind==="shape"):[];
  }

  function addGroupActions(){
    if(desktop&&!local&&!selectedWireframe&&!editor.selectionLocked&&!editor.selectedTopics.size&&
        (nodeIds.length||editor.selectedIds.length>1&&!batchTopics)){
      const alignment=objectAlignment(inside,editor,enabled,shortcutLabel);
      if(editor.selectedIds.length>1)inside.prepend(alignment);
      if(sections.length)sections[0].parts.push(alignment);
      else add("alignment",tr("对齐与分布"),alignment);
    }
    const group=availableGroupActions();
    if(desktop&&!local&&group.length&&!editor.selectionLocked&&!contextPropertiesSelection()){
      const box=node("div",undefined,"standalone-actions");
      for(const action of group){
        const b=actionButton(box,inside,groupLabel(action),()=>{if(invokeGroup(action))canvas.focus({preventScroll:true});});
        b.dataset.groupAction=action;b.title=groupKey(action)??groupLabels[action];
      }
      add("group",tr("分组"),box);inside.append(box);
    }
  }

  function needsFontFields(){
    // Desktop mind maps own scoped font slots. An image-only topic intentionally has none.
    return !font&&!(desktop&&item?.kind==="mindmap")&&!ganttSelection.current&&!dayEditor.active&&!activeNote()&&!flow.selectedWaypoint&&paths.mode!=="anchors"&&!editor.selectionLocked&&editor.selectedIds.length&&!(item&&(isCard(item)||isChart(item)||item.kind==="text"||item.kind==="table"));
  }

  function addFontFields(){
  const topic=item?.kind==="mindmap"&&!batchTopics?focusedMapTopic(item):undefined;
  const live=liveProperties(editor,node("form",undefined,"font-properties"),()=>enabled()&&!lockControlsBusy()&&!mindDraft);
  const section=desktop?undefined:item?.kind==="mindmap"?
    sections.find(s=>s.key==="appearance")??sections[0]:sections.find(s=>s.key==="label");
  const parent=section?node("div"):live.form;
  if(section)live.form.append(parent);
  font=selectionFont(editor,live,topic?.topicId,parent,nodeIds.length?nodeIds:editor.selectedIds);
  if(font){
    auxiliaryProperties.push(live.dispose);
    if(desktop){
      inside.prepend(live.form);
      // Node and connector fonts belong to their labels. Keep the same
      // picker alive as tabs switch, without exposing it on style pages.
      if(item?.kind!=="mindmap"){
        const target=selectedWireframe?sections.find(s=>s.key===tr("共同外观")):
          sections.find(s=>s.key==="label")??sections.find(s=>s.key!=="group"&&s.key!=="alignment");
        if(target)target.parts.unshift(live.form);
        else add("font",tr("字体"),live.form);
      }
    }else if(section)section.parts.unshift(parent);
    else{
      inside.append(live.form);
      add("font",tr("字体"),live.form);
    }
  }else live.dispose();
  }

  function buildPropertyPages(){
    const pages=sections.map(s=>{
      if(["ink","path"].includes(s.key)||s.key==="appearance"&&item?.kind!=="mindmap")return {...s,label:tr("外观")};
      if(s.key==="ends")return {...s,label:tr("端点与拐点")};
      return s;
    });
    if(desktopProperties&&editor.selectedIds.length&&!pages.length&&(editor.selectionLocked||editor.selectedIds.length>1)){
      const info=node("div",undefined,"property-message");
      info.append(node("p",editor.selectionLocked?tr("选区内有 ")+editor.lockedSelectionCount+tr(" 个已锁定图层。"):tr("这些对象没有共同属性。单独选中一个对象即可调整。")));
      if(editor.selectionLocked)actionButton(info,inside,tr("解锁所选对象"),()=>changeObjectLocks(false));
      inside.append(info);pages.push({key:"selection",label:tr("选区"),parts:[info]});
    }
    return pages;
  }

  function updateFormatControls(){
    if(!hasDesktopFields&&!(isWeb(item)&&mindPanelFields.contains(inside)))propertyContent.replaceChildren(inside);
    if(lite())formatBar.configure(owner,[],direct.slice(0,4),false);
    else formatBar.configure(owner,sections,direct,mindDockSelection()&&!outlineEditor.active);
  }

}
let branchHighlight:{map:MindMap;id:Id;selection:Map<Id,Set<Id>>}|undefined;
function visibleBranch(){
  if(mindPanel.hidden||desktopProperties?.mindScope!=="structure"||mind.pointer){branchHighlight=undefined;return;}
  const ref=singleTopicSelection(),map=ref&&getMap(editor,ref.mapId);
  if(!ref||!map||ref.topicId===map.rootId)return;
  if(branchHighlight?.map===map&&branchHighlight.id===ref.topicId)return branchHighlight.selection;
  const branch=branchSelection(map,new Set([ref.topicId]));
  if(!branch)return;
  const selection=new Map([[map.id,branch.all]]);
  branchHighlight={map,id:ref.topicId,selection};
  return selection;
}
function focusedMapTopic(map:MindMap):TopicRef|undefined{
  if(mind.selected?.mapId===map.id)return mind.selected;
  const range=editor.selectedTopics.get(map.id);
  if(range?.size===1)return {mapId:map.id,topicId:range.values().next().value!};
}
function actionButton(parent:HTMLElement,owner:HTMLElement,label:string,run:()=>void,options:{disabled?:boolean;title?:string;glyph?:string}={}){
  return propertyWidget(parent,{kind:"action",label,run,...options},owner) as HTMLButtonElement;
}
function nodeForm(item:ShapeObject|undefined,owner:HTMLElement,ids:readonly Id[]=editor.selectedIds){
  const block=node("div",undefined,"flow-properties"),form=node("form",undefined,"transform");
  const live=liveProperties(editor,form,()=>propertyHost.contains(block)&&!textOverlay.active&&!reopening);
  auxiliaryProperties.push(live.dispose);
  block.append(form);
  if(!item||desktop&&textOverlay.active){
    nodeTypography(form,live,editor,ids,()=>activeTheme);
    return {block,live};
  }
  const field={name:"flow-label",caption:tr("节点文字")};
  const input=item.shape==="diamond"
    ?propertyWidget(form,{...field,kind:"input",label:field.caption,className:"flat-input"}).querySelector("input")!
    :propertyWidget(form,{...field,kind:"textarea"}).querySelector("textarea")!;
  input.id="flow-label";input.enterKeyHint="done";
  limitTextInput(input,Math.max(item.label.length,MAX_LABEL_LENGTH));
  if(desktop){
    input.addEventListener("input",()=>{if(item.id===desktopNamingId)desktopLabelDraft=input;});
    const finish=()=>{
      if(desktopLabelDraft!==input)return;
      desktopLabelDraft=undefined;desktopAutosave?.changed();
    };
    input.addEventListener("blur",finish);
    form.addEventListener("keydown",event=>{
      if(event.target!==input||event.isComposing||event.keyCode===229)return;
      if(event.key==="Enter"&&(!event.shiftKey||input instanceof HTMLInputElement)||event.key==="Escape")finish();
    });
  }
  live.input(input,"修改节点文字",d=>(d.objects[item.id] as ShapeObject).label,d=>withFlowNodeLabel(d.objects[item.id] as ShapeObject,input.value));
  if(desktop){
    nodeTypography(form,live,editor,ids,()=>activeTheme);
    pictureActions(block,owner,{kind:"node",id:item.id});
  }else{
    const typography=node("div",undefined,"transform-fields");
    form.append(typography);
    flowLabelProperties(typography,live,editor,item);
    const direction=propertyWidget(typography,{kind:"select",name:"flow-label-direction",caption:tr("文字方向"),values:[["horizontal",tr("横排")],["vertical",tr("竖排")]]}).querySelector("select")!;
    live.watch(()=>{direction.value=(editor.doc.objects[item.id] as ShapeObject).labelDirection??"horizontal";});
    direction.addEventListener("change",()=>live.write(direction,"修改节点文字方向",d=>{
      const shape=d.objects[item.id] as ShapeObject;
      const labelDirection=direction.value==="vertical"?"vertical":"horizontal";
      return labelDirection===(shape.labelDirection??"horizontal")?shape:{...shape,labelDirection};
    },false));
    actionButton(block,owner,tr("删除节点"),()=>{if(live.current())deleteFlowSelection(editor);}).dataset.action="delete";
  }
  return {block,live};
}
function waypointCoordinates(row:HTMLElement,live:ReturnType<typeof liveProperties>,id:Id,i:number){
  for(const axis of ["x","y"] as const){
    live.number(row,"pin"+i+axis,tr("拐点 ")+(i+1)+" "+axis.toUpperCase(),d=>(d.objects[id] as Connector).waypoints[i][axis],(d,n)=>{
      const line=d.objects[id] as Connector;
      return {...line,waypoints:line.waypoints.map((p,k)=>k===i?{...p,[axis]:n}:p)};
    },undefined,undefined,true);
  }
}
function connectorActions(item:Connector,owner:HTMLElement,properties:ReturnType<typeof connectorProperties>):HTMLDivElement{
  const block=node("div",undefined,"flow-properties");
  function run(fn:()=>void){
    if(!propertyHost.contains(block)||editor.busy||textOverlay.active||reopening||editor.selection!==item.id)return;
    inspectorDraft?.reset();fn();
  }
  block.append(node("h3",tr("端点绑定")));
  for(const field of ["from","to"] as const){
    const endpoint=node("div",undefined,"endpoint-rows"),name=field==="from"?tr("起点"):tr("终点");
    const end=item[field],target=end.kind==="anchor"?editor.doc.objects[end.objectId]:undefined;
    const bound=target?.kind==="mindmap"&&end.kind==="anchor"&&end.topicId?target.topics[end.topicId]?.text:target&&title(target);
    const caption=node("span",name+" · "+(end.kind==="anchor"?desktop&&bound||tr("绑定"):tr("自由")));
    caption.title=caption.textContent??"";endpoint.append(caption);
    actionButton(endpoint,owner,tr("重绑"),()=>run(()=>{setFlowMode("connect");if(flow.beginRebind(item.id,field)){dismissCanvasPanel();updateChrome();invalidate();}}));
    if(item[field].kind==="anchor")actionButton(endpoint,owner,tr("解绑"),()=>run(()=>detachConnectorEnd(editor,item.id,field)));
    block.append(endpoint);
  }
  const waypoints=node("div",undefined,"flow-properties");
  waypoints.append(node("h3",tr("手动拐点")));
  properties.watch(()=>{waypoints.hidden=desktop&&!item.waypoints.length||(editor.doc.objects[item.id] as Connector).routing==="straight";});
  if(!desktop)actionButton(waypoints,owner,tr("添加拐点"),()=>run(()=>addWaypoint(editor,item.id)));
  for(let i=0;i<item.waypoints.length;i++){
    const row=node("form",undefined,"waypoint-row"),live=liveProperties(editor,row,()=>propertyHost.contains(block)&&!textOverlay.active&&!reopening);
    auxiliaryProperties.push(live.dispose);
    row.append(node("span",String(i+1)));
    waypointCoordinates(row,live,item.id,i);
    actionButton(row,owner,tr("删除"),()=>run(()=>removeWaypoint(editor,item.id,i)),{title:tr("删除第 ")+(i+1)+tr(" 个手动拐点")});
    waypoints.append(row);
  }
  block.append(waypoints);
  if(!desktop)actionButton(block,owner,tr("删除连线"),()=>run(()=>deleteFlowSelection(editor))).dataset.action="delete";
  return block;
}
function updateStatus() {
  if(lifetime.signal.aborted)return;
  pictureImports.resume();
  const importBusy=importsBusy();
  const selected=activeCopy??defaultCopy;
  const alternates=alternateCopies(selected),target=writeSlot();
  const {manualLockHint,auto,fileStatus}=localSaveHints();
  const journal=desktopAutosave;
  const diskNotice=currentDiskNotice();
  const desktopStatus=desktopSaveCaption();
  const calendarStatus=calendarSaveCaption();
  const caption=saveCaption();
  // Keep detailed copy and recovery messages available in the tooltip and settings.
  publishStatus();
  syncSourceControls();
  const notice=canvasNotice();
  syncZenSave();
  ui.patch("canvas-notice",{hidden:!notice,caption:notice});
  syncSaveButton();
  const switching=reopening||Boolean((desktopFiles||portable)&&saving);
  syncCopyButtons();
  syncFileCommands();
  syncExports();
  ui.patch("tool-image",{disabled:reopening});

  function localSaveHints(){
    const manualLockHint=selected==="fallback"&&localCopies?.fallbackReadOnly()?chromeText.noLock:undefined;
    const auto=recovery?.state==="saved"?(recovery.onReserve?tr("已保存到备用副本，请导出工程"):
      android?tr("已保存到应用内"):chromeText.autosavedTo+localPlace):recovery?.state==="pending"?chromeText.autosaving:undefined;
    const linked=original&&androidDocumentStatus(original.state,original.persisted);
    const fileStatus=linked&&(original?.blocked?linked+(auto?" · "+auto:""):localDraft()?tr("输入草稿仅保存在应用内"):linked);
    return {manualLockHint,auto,fileStatus};
  }

  function currentDiskNotice(){
    return desktopDiskState==="deleted"?desktopSaveError??chromeText.fileDeleted:
      desktopDiskState&&(hasUnsavedDesktopContent()?(desktopDiskState==="changed"?chromeText.fileChanged:chromeText.cannotLoad)+chromeText.saveAsAdvice:
      desktopDiskState==="changed"?chromeText.syncLater:
      desktopDiskState==="invalid"?chromeText.invalidFile:chromeText.cannotRead);
  }

  function desktopSaveCaption(){
    return desktopSaveError??diskNotice??(journal?.error?chromeText.autosaveFailed+journal.error:journal?.writing||journal?.pending?chromeText.autosaving:
      journal?.fallback?chromeText.recoverySaved+journal.fallback:desktopRenameHint??(desktopFileId&&!desktopChanged?chromeText.fileSaved:
      desktopChanged?(protectingEmpty()?tr("画板已清空，原件未覆盖"):localNote()?tr("临时笔记已保存到本机"):chromeText.recoveryAutosaved):desktopFileId?chromeText.fileSaved:chromeText.newBoard));
  }

  function calendarSaveCaption(){
    return dayEditor.recoverable?
      (desktopFiles?journal&&!journal.pending&&!journal.writing&&!journal.error:recovery?.state==="saved")?chromeText.draftSaved:chromeText.editingSchedule:undefined;
  }

  function publishStatus(){
    const copyHint=ui.offline&&recovery?.state==="ready"&&activeCopy&&target!==activeCopy&&canSaveLocally()&&
      !savedHint&&!saving&&!importBusy&&!reopening&&!unopenedLocalBoard&&!calendarStatus;
    const label=copyHint?(editor.history.revision?chromeText.unsaved:chromeText.portable):
      caption.startsWith(chromeText.fileSaved)?chromeText.saved:caption.startsWith(chromeText.recoveryAutosaved)?chromeText.recoveryOnly:caption;
    const originState=original?.blocked?"conflict":original?.origin.dirty?"pending":undefined;
    ui.patch("status",{caption,title:caption,"data-workspace":originState??recovery?.state,"data-save-label":android?caption:desktop?label:undefined});
  }

  function syncSourceControls(){
    if(android)ui.patch("android-original",{hidden:!original,caption:projectNames.fileName,title:original?.state,
      selected:original?.persisted,checked:original?.previous,disabled:!!(choosingDesktopFile||reopening||saving||importBusy||original?.state==="writing"||storageRead==="checking")});
    if(!savedHint)ui.patch("mind-workbench-status",{hidden:true,caption:""});
  }

  function canvasNotice(){
    const warning=diskNotice??desktopSaveError??desktopRenameHint??(journal?.error?chromeText.autosaveFailed+journal.error:journal?.fallback?chromeText.recoverySaved+journal.fallback:
      savedHint?.includes(chromeText.failed)?savedHint:undefined);
    const detail=versionWarning??temporaryNotice;
    const notice=obsidian?detail:warning&&detail?warning+" · "+detail:warning??detail;
    return notice;
  }

  function syncZenSave(){
    if(zen){
      const failure=saveConflict||["conflict","startup-edited","quota","failed"].includes(recovery?.state??"");
      ui.patch("zen-save",{"aria-busy":Boolean(saving||journal?.writing||journal?.pending||recovery?.state==="pending"),
        caption:diskNotice??desktopSaveError??(journal?.error?chromeText.autosaveFailed+journal.error:
          failure||savedHint?.includes(chromeText.saveFailed)||savedHint?.includes(chromeText.saveAsFailed)?caption:undefined)});
    }
  }

  function syncSaveButton(){
    ui.patch("save",{disabled:Boolean(reopening||ink.drawing||(bridgePage?!liveCommands:desktopFiles?
      storageRead==="checking"||saving||importBusy:portable||webJoin?saving||importBusy:android?choosingDesktopFile||importBusy:!canSaveLocally())),
      ...(bridgePage||desktopFiles?{title:chromeText.saveFile,"aria-label":chromeText.saveFile}:{})});
  }

  function syncCopyButtons(){
    const labeled=Boolean(alternates.length&&selected);
    ui.patch("open",{hidden:!desktopFiles&&!recoveryChoices.length,disabled:switching||storageRead==="checking"||!mac&&!selected,caption:labeled?copyLabels[selected!]:chromeText.reopen,
      title:labeled?chromeText.openLocal+copyLabels[selected!]:chromeText.currentLocal});
    for(const [index,button] of alternateCopyButtons.entries()){
      const slot=alternates[index];
      ui.patch(button,{hidden:!slot,disabled:switching||storageRead==="checking",
        ...(slot?{caption:copyLabels[slot],title:chromeText.openLocal+copyLabels[slot]}:{})});
    }
  }

  function syncFileCommands(){
    ui.patch("project-open",{disabled:switching||bridgePage});
    if(android)ui.patch("android-pick",{disabled:!!(switching||saving||importBusy||choosingDesktopFile||storageRead==="checking")});
    ui.patch("desktop-open",{disabled:switching||closingDesktop});
    ui.patch("desktop-legacy-open",{disabled:switching||closingDesktop});
    ui.patch("desktop-save-as",{disabled:switching||closingDesktop||importBusy});
    if(desktopFiles)ui.patch("board-security",{disabled:switching||closingDesktop||importBusy||securityBusy,"aria-pressed":desktopEncrypted});
    if(desktop)ui.patch("desktop-rename",{disabled:switching||closingDesktop||importBusy||storageRead==="checking"||ink.drawing});
  }

  function syncExports(){
    const fileActionBusy=Boolean(reopening||saving||importBusy||choosingDesktopFile||closingDesktop);
    ui.patch("project-export",{disabled:reopening||(android||mac||windows)&&fileActionBusy});
    ui.patch("project-export-editable",{disabled:reopening||(android||mac||windows)&&fileActionBusy});
    if(android||ui.offline)ui.patch("project-new",{disabled:fileActionBusy||storageRead==="checking"});
    ui.patch("mind-import-file",{disabled:fileActionBusy});
    ui.patch("project-export-markdown",{disabled:fileActionBusy});
    ui.patch("project-export-png",{disabled:fileActionBusy});
    ui.patch("project-print",{disabled:fileActionBusy});
    ui.patch("project-export-html",{disabled:fileActionBusy});
  }
  if(desktopClosePending&&!reopening&&!importBusy&&!choosingDesktopFile){
    desktopClosePending=false;queueMicrotask(requestDesktopClose);
  }

  function saveCaption(){
    return saving?chromeText.saving:
      reopening?chromeText.opening:importBusy?pictureBackpressure?chromeText.importPending+pictureQueueMessage:chromeText.importing:desktopFiles?
      (calendarStatus&&!desktopSaveError&&!diskNotice&&!journal?.error?calendarStatus:savedHint?desktopStatus+" · "+savedHint:desktopStatus):(saveConflict?chromeText.conflict:
      recovery?.state==="conflict"?chromeText.sessionConflict:
      recovery?.state==="startup-edited"?chromeText.recoveryEdited:
      recovery?.state==="quota"?chromeText.quota:
      recovery?.state==="failed"?chromeText.retrying:
      recovery?.state==="unavailable"?(manualLockHint??chromeText.noStorage):undefined) ??
      fileStatus ?? calendarStatus ?? (savedHint&&auto?savedHint+" · "+auto:savedHint) ?? manualLockHint ?? localStatus();
  }

  function localStatus(){
    if(bridgePage)return (editor.dirty?chromeText.cliUnsaved:chromeText.cliSynced);
    if(obsidian)return (editor.dirty?chromeText.unsaved:"Obsidian");
    if(webJoin)return tr("网页协作 · 设置跟随主持人");
    if(portable)return (editor.dirty?chromeText.portableDirty:chromeText.portable);
    if(storageRead==="checking")return chromeText.checking;
    if(!hasStorage)return (android?chromeText.noDeviceStorage:chromeText.noBrowserStorage);
    if(storageRead==="failed")return chromeText.localError;
    if(requireChoice&&!activeCopy)return (unreadableCopy?chromeText.unverified:chromeText.copies);
    if(auto)return auto;
    if(unopenedLocalBoard)return chromeText.unopened;
    return copyStatus();
  }

  function copyStatus(){
    const notice=localCopies?.hasIndexed()?migrationNotice(activeCopy,target,localCopies.vacant):
      unavailableCopy(editor.doc.schemaVersion,importedVersion);
    return notice??(editor.dirty?chromeText.unsaved:chromeText.savedTo+localPlace);
  }
}
function setPressed(id:string,pressed:boolean){ui.patch(id,{selected:pressed});}
function gridHint(){
  const grid=editor.gestureGrid;
  if(!grid)return "";
  return (grid.pattern==="lines"?chromeText.snapLines:grid.pattern==="isometric"?chromeText.snapIsometric:chromeText.snapGrid)+chromeText.step+grid.step;
}
function displayedGuides():EditorSession["alignmentGuides"]{
  const feedback=avoidance?.displayFeedback;
  return feedback?feedback.guides:editor.alignmentGuides;
}
function resizeHint(box:{width:number;height:number}){
  if(avoidance?.constrainedDrop&&avoidance.displayFeedback&&!avoidance.displayFeedback.preview.objects.size)
    return tr("此处无法放置")+keyHint("cancel",chromeText.cancel);
  const matched=(axis:"x"|"y")=>displayedGuides()?.some(g=>g.kind==="size"&&g.axis===axis);
  const size=(matched("x")?chromeText.matchedWidth:chromeText.width)+Number(box.width.toFixed(2))+" · "+
    (matched("y")?chromeText.matchedHeight:chromeText.height)+Number(box.height.toFixed(2));
  const grid=gridHint();
  const mode=!snapMoves&&!grid?"":editor.alignmentBypassed?chromeText.paused:(grid?" · "+grid:"")+chromeText.pauseHint;
  return size+mode+keyHint("cancel",chromeText.cancel);
}
function dragSnapHint():string{
  const constrained=avoidance?.constrainedDrop&&avoidance.displayFeedback;
  const grid=constrained?"":gridHint();
  if(!snapMoves&&!grid&&!constrained)return editor.draggingCopies?chromeText.dragCopies+keyHint("cancel",chromeText.cancel):chromeText.dragFree+keyHint("cancel",chromeText.cancel);
  if(editor.alignmentBypassed)return chromeText.resume+keyHint("cancel",chromeText.cancel);
  const labels:string[]=grid?[grid]:[];
  if(constrained)labels.push(constrained.preview.objects.size?tr("已避让"):tr("此处无法放置"));
  appendGuideLabels();
  const alignment=labels.join(" · ")||chromeText.noSnap;
  if(labels.length>1)return (editor.draggingCopies?chromeText.copyHint:"")+alignment+keyHint("cancel",chromeText.cancel);
  const mode=editor.alignmentCentersOnly?chromeText.centers:chromeText.shiftCenters;
  const tips=editor.draggingCopies?chromeText.copyHint+alignment:alignment+chromeText.pause;
  return tips+(snapMoves&&!grid?" · "+mode:"")+keyHint("cancel",chromeText.cancel);

  function appendGuideLabels(){
    const gaps=new Set<string>(),english=language()==="en";
    for(const guide of displayedGuides()??[]){
      const {axis}=guide;
      if(guide.kind==="spacing")gaps.add((axis==="x"?chromeText.horizontalGap:chromeText.verticalGap)+guide.label);
      else if(guide.kind==="alignment"){
        if(guide.paired&&guide.source===2)continue;
        const anchors=axis==="x"?[chromeText.left,chromeText.middleX,chromeText.right]:[chromeText.top,chromeText.middleY,chromeText.bottom];
        const count=guide.count>2||guide.paired?guide.count+chromeText.objects+(english?" · ":""):"";
        const aligned=english||guide.source===1?anchors[guide.source]:anchors[guide.source][0];
        if(guide.paired)labels.push(count+(axis==="x"?chromeText.bothX:chromeText.bothY));
        else labels.push(guide.source===guide.edge?count+aligned+chromeText.aligned:anchors[guide.source]+chromeText.snapTo+anchors[guide.edge]);
      }
    }
    labels.push(...gaps);
  }
}
function contextPropertiesObject(item:BoardObject|undefined){
  return item?.kind==="image"||item?.kind==="connector"||item?.kind==="shape"&&!isGantt(item)||item?.kind==="text";
}
function contextPropertiesSelection(){
  return editor.selectedIds.length>0&&editor.selectedIds.every(id=>contextPropertiesObject(editor.doc.objects[id]));
}
function gridOwner(){
  if(!desktop||editor.selectedIds.length!==1||!editor.selection||editor.selectedTopics.size||mind.selected)return;
  const map=getMap(editor,editor.selection);
  if(map?.layout==="grid"&&!editor.selectionLocked)return {mapId:map.id,topicId:map.rootId};
}
function mindDockSelection(){
  return editor.selectedIds.length>0&&editor.selectedIds.every(id=>editor.doc.objects[id]?.kind==="mindmap");
}
let editingPath=false;
let frameSnapHint=false;
let displayedZoom:number|undefined;
function showZoom(zoom:number){
  if(displayedZoom===zoom)return;
  displayedZoom=zoom;
  ui.patch("zoom-read",{caption:zoomLabel(zoom)});
  ui.patch("zoom-out",{disabled:zoom<=ZOOM.min});
  ui.patch("zoom-in",{disabled:zoom>=ZOOM.max});
}
function updateEmptyHint(){
  const hint=lite()&&!editor.doc.order.length&&!reopening&&!securityBusy&&!textOverlay.active&&!textArmed&&!mind.armed&&
    !inkArmed&&!flow.mode&&!stickers.visible&&!zen&&!activeNote()&&!startupPreview;
  ui.patch("empty-board-hint",{hidden:!hint,caption:hint?(creation.doubleClick==="text"?
    tr("双击写字，也可以粘贴图片"):tr("双击贴便签，也可以粘贴图片")):""});
}
function updateChrome() {
  syncPractice();
  armPlacement();
  syncEditingTarget();
  inspectorDraft?.syncMode?.();
  desktopProperties?.syncVisibility();
  const drawing=paths.mode==="draw",editingAnchors=paths.mode==="anchors";
  syncPlacementTools();
  syncPathTools();
  setPressed("tool-ink",inkArmed);setPressed("ink-finger",fingerInk);inkTools.sync(ink.erasing);
  ui.patch("ink-tools",{hidden:!inkArmed||textOverlay.active});
  const mindSelection=mindDockSelection();
  const hand=syncPointerTools();
  syncFlowTools();
  setPressed("tool-mind",mind.armed||!desktop&&mind.active);
  const focused=mind.selected,layoutRef=mind.armed?undefined:focused??gridOwner(),map=layoutRef&&getMap(editor,layoutRef.mapId);
  const topic=map&&focused?map.topics[focused.topicId]:undefined;
  const scope=map&&layoutRef?topicStructureView(map,layoutRef.topicId):undefined;
  const grid=scope?.layout==="grid"&&!lite();
  const timeline=scope?.layout==="timeline";
  const summaryTools=canShowSummaryTools();
  const mindDock=showMindDock();
  syncMindTools();
  const box=selectionBox();
  const selectedPin=flow.selectedWaypoint;
  const selectedObject=editor.selectedIds.length===1&&editor.selection?editor.doc.objects[editor.selection]:undefined;
  const editingNote=activeNote()?.entry;
  ui.patch("tool-element-notes",noteToolState(editor,selectedNoteRef(),editingNote?.ref));
  // The avoidance solver runs at paint time. Do not publish the raw pointer's
  // measurements to the toolbar while the canvas is showing a different pose.
  const guidance=editingNote?editingNote.readOnly?chromeText.noteReadOnly:touchLayout.matches?chromeText.noteTouch:
    chromeText.noteLine+(shortcuts().apple?"⌘":"Ctrl")+chromeText.noteSave:
    multiSelect?chromeText.multiHint:hand||space?chromeText.pan:downstream.hint??editorGuidance();

  publishGuidance();
  syncCreationButtons();
  syncCanvasCursor();
  syncHistoryButtons();
  if(!startupPreview)showZoom(editor.camera.zoom);
  outlineEditor.sync();
  if(ganttDialog.open)syncGantt();
  if(desktop&&ui.desktopMenu.read())refreshDesktopMenu();
  if(layoutController?.hasCommands())syncLayoutCommands();

  function syncPractice(){
    todos?.refresh();
    if(android)workspaceRoot.toggleAttribute("data-node-editing",!!textOverlay.nodeBox);
    updateEmptyHint();
    if(practice?.visible){
      const writing=mindDraft?.map.id===practiceParent.mapId&&mindDraft.addition?.relation==="child"&&
        mindDraft.addition.relativeTo===practiceParent.topicId;
      ui.onboarding.set(practice.step(editor.doc,singleTopicSelection(),writing));
    }
  }

  function armPlacement(){
    if(mind.armed)placement.arm("mind");
    else if(textArmed)placement.arm(sectionArmed?"section":tableTool??cardArmed);
    else if(inkArmed&&!inkTools.eraser&&!inkTools.laser)placement.arm("ink",inkTools.brush());
    else if(paths.mode==="draw"&&!paths.points.length)placement.arm("path");
    else placement.arm(flow.shapeTool??(flow.mode==="connect"&&!flow.working?"connector":undefined),undefined,flow.shapeTool?flow.prototypeShape:undefined);
    placement.setOutline(flow.shapeTool?flow.outlinePattern:undefined);
  }

  function syncPlacementTools(){
    if(editingPath!==editingAnchors){
      editingPath=editingAnchors;
      sounds.cue(editingPath?"edit":"finish");
    }
    // Keep the selection for Escape, but do not offer commands against the old object while placing a new one.
    const pause=desktop&&!textOverlay.active&&(drawing||inkArmed||textArmed||mind.armed||!!stickers.armed||Boolean(flow.mode)||editor.tool==="hand");
    if(selectionToolsPaused!==pause||desktop&&compactMindPanel.matches&&compactTextEditing!==(textOverlay.active||!!activeNote())){
      selectionToolsPaused=pause;
      viewport.toggleAttribute("data-placing",pause);
      syncMindPanel();
    }
  }

  function syncPathTools(){
    setPressed("tool-path",drawing);
    ui.patch("path-tools",{hidden:!paths.mode||textOverlay.active});
    const finishCaption=editingAnchors?chromeText.finishEdit:chromeText.finishPath;
    ui.patch("path-finish",{hidden:paths.polygon,caption:finishCaption,shortcut:!paths.inserting,title:finishCaption,
      disabled:Boolean(paths.pointer)||drawing&&paths.points.length<2});
    ui.patch("path-segment-label",{hidden:!editingAnchors});
    ui.patch("path-convert",{hidden:!editingAnchors,disabled:Boolean(paths.pointer)||paths.inserting,caption:paths.curved?chromeText.toLine:chromeText.toCurve});
    ui.patch("path-part",{hidden:!editingAnchors||!paths.curved,disabled:Boolean(paths.pointer)||paths.inserting,value:paths.part});
    ui.patch("path-insert",{hidden:!editingAnchors,selected:paths.inserting,disabled:Boolean(paths.pointer)||!paths.canInsert,
      title:paths.canInsert?chromeText.toggleInsert:chromeText.pathFull});
    ui.patch("path-segment",{disabled:Boolean(paths.pointer),...(editingAnchors?{max:String(paths.segmentCount)}:{})});
    if(editingAnchors&&document.activeElement!==segmentPicker)segmentPicker.value=String(paths.segment+1);
    ui.patch("path-close",{hidden:!drawing,caption:paths.polygon?tr("完成多边形"):tr("闭合路径"),disabled:Boolean(paths.pointer)||paths.points.length<3});
  }

  function syncPointerTools(){
    const multiLabel=multiSelect?chromeText.finishMulti:chromeText.multi;
    ui.patch("tool-multi",{selected:multiSelect,caption:multiSelect?chromeText.done:chromeText.multi,title:multiLabel,"aria-label":multiLabel});
    setPressed("tool-select",!multiSelect&&editor.tool==="select"&&!drawing&&!inkArmed&&!textArmed&&!flow.mode&&!stickers.armed&&!mind.armed&&(desktop||!mind.active));
    const hand=editor.tool==="hand"&&!textArmed;
    setPressed("tool-hand",hand);
    return hand;
  }

  function syncFlowTools(){
    setPressed("tool-connect",flow.mode==="connect"&&!flow.paletteTool);
    ui.patch("connect-tools",{hidden:flow.mode!=="connect"||!!flow.paletteTool||textOverlay.active});
    if(flow.mode==="connect"){
      const opts=flow.options,disabled=flow.working;
      ui.patch("connect-snap",{selected:opts.snap,disabled});
      for(const [key] of connectionMenus)ui.patch("connect-"+key,{value:opts[key],disabled:disabled||key==="arrowhead"&&opts.arrow==="none"});
    }
    const choosingShape=flow.paletteOpen&&!textOverlay.active&&!mind.armed&&!textArmed&&!inkArmed&&!paths.mode;
    ui.patch(lite()?"shape-stickers":"tool-stickers",{selected:!!stickers.armed,"aria-expanded":stickers.visible});
    ui.patch("tool-shapes",{selected:choosingShape,"aria-expanded":choosingShape});
    ui.patch("shape-palette",{hidden:!choosingShape});
    for(const kind of ["process","decision","line","arrow"])setPressed("shape-"+kind,choosingShape&&flow.paletteTool===kind);
  }

  function canShowSummaryTools(){
    return summaries.tools(editor.tool==="select"&&!mind.armed&&!inkArmed&&!textArmed&&!paths.mode&&!stickers.armed&&
      !flow.mode&&!textOverlay.active&&!reopening&&!outlineEditor.active&&!taskLinks.pick.active,focused);
  }

  function showMindDock(){
    return editor.tool==="select"&&!inkArmed&&!textArmed&&!paths.mode&&!stickers.armed&&(!flow.mode||flow.mode==="connect")&&
      (mindSelection&&!selectionToolsPaused&&(!desktop||mind.active||grid||lite()&&formatBar.hasTools)||mind.armed);
  }

  function syncMindTools(){
    ui.patch("mind-tools",{hidden:!mindDock&&!summaryTools});
    ui.patch("mind-create-layout",{hidden:!mind.armed,value:creationLayout});
    ui.patch("mind-example-control",{hidden:!mind.armed});
    if(!mind.armed)hidePopup(creationMenu);
    if(desktop){
      ui.patch("mind-outline",{hidden:!mind.armed});
      ui.patch("mind-import-file",{hidden:!mind.armed});
    }else{
      ui.patch("mind-outline",{hidden:summaries.active||lite()});
      ui.patch("mind-import-file",{hidden:summaries.active||lite()});
    }
    ui.patch("mind-format-tools",{hidden:mind.armed||textOverlay.active||!mindSelection});
    ui.patch("mind-done",{hidden:!mind.active&&!mind.armed});
    for(const id of ["mind-child","mind-edit"])ui.patch(id,{hidden:!topic});
    ui.patch("mind-sibling",{hidden:!topic||topic.id===map?.rootId});
    // A nested grid can belong to an ancestor branch that the current panel cannot edit.
    ui.patch("mind-grid-column-control",{hidden:!grid});
    ui.patch("mind-grid-columns",{value:String(scope?.structureOptions?.gridColumns??""),disabled:textOverlay.active});
    ui.patch("mind-add-time",{hidden:!timeline});
    ui.patch("mind-schedule",{hidden:!timeline});
    ui.patch("mind-fold",{hidden:!topic?.childIds.length,caption:topic?.collapsed?chromeText.expand:chromeText.collapse});
  }

  function publishGuidance(){
    // Passive selection hints belong in the property header. Keep live drawing and drag feedback on canvas.
    updateSelectionActions();
    const passive=desktop&&!editingNote&&!!selectedObject&&!editor.selectionLocked&&!hand&&!space&&!inkArmed&&!textArmed&&!mind.armed&&!paths.mode&&
      !flow.working&&!flow.mode&&!editor.busy&&!textOverlay.active&&!downstream.hint&&!selectedPin&&!editor.editingGroup;
    frameSnapHint=guidance===null;
    if(guidance!==null)ui.patch("flow-help",{hidden:!guidance||passive,caption:guidance});
    if(desktop)ui.patch("mind-panel-title",{title:passive&&guidance!==null?guidance:undefined});
  }

  function syncCreationButtons(){
    setPressed("tool-document",cardArmed==="markdown");
    setPressed("tool-sticky",cardArmed==="sticky");
    ui.patch("document-tools",{hidden:cardArmed!=="markdown"});
    setPressed("tool-calculator",cardArmed==="calculator");
    setPressed("place-table",tableTool==="table");
    setPressed("tool-gantt",tableTool==="gantt");
    setPressed("tool-calendar",tableTool==="calendar");
    setPressed("tool-tier",tableTool==="tier");
    setPressed("tool-todo",tableTool==="todo");
    setPressed("tool-timer",tableTool==="timer");
    setPressed("tool-section",sectionArmed);
    if(zen){
      const tool=["multi","hand","path","ink","connect","shapes","mind","table","section","document","sticky"]
        .find(id=>ui.control("tool-"+id).read().selected)??"select";
      ui.patch("zen-tools",{value:tool==="sticky"&&placement.color==="transparent"?"text":tool});
    }
    ui.patch("layers-panel",{inert:ink.drawing});
  }

  function syncCanvasCursor(){
    const tableAxis=editor.resizingTableAxis;
    canvas.style.cursor=tableAxis?(tableAxis==="row"?"row-resize":"col-resize"):rightPress?.lastPanPoint||ink.panning?"grabbing":editor.draggingCopies?"copy":paths.mode?(paths.pointer&&editingAnchors&&!paths.inserting?"grabbing":"crosshair"):editor.resizingText&&box?.kind==="text"?textWidthCursor(box.rotation):editor.transforming?"grabbing":inkArmed||sectionArmed||tableTool?"crosshair":textArmed?"text":mind.armed||flow.mode||flow.pointer?"crosshair":editor.preview?"move":editor.tool==="hand"||space?"grab":"default";
    paintInkCursor();
    if(stickers.armed&&!space&&!editor.busy&&!rightPress)canvas.style.cursor="crosshair";
  }

  function syncHistoryButtons(){
    const undoDisabled=summaries.picking?!summaries.canUndo:!editor.canUndo&&!textOverlay.active;
    const redoDisabled=summaries.picking?!summaries.canRedo:!editor.canRedo||textOverlay.active;
    const scopeHint=editor.editingGroup?tr("隔离中只能撤销或重做当前组内未锁定的更改。"):undefined;
    ui.patch("undo",{disabled:undoDisabled,title:summaries.picking?tr("撤销来源选择"):undoDisabled&&editor.history.past.length?scopeHint??chromeText.undoLocked:chromeText.undo});
    const redoHint=textOverlay.active?chromeText.redoText:scopeHint??chromeText.redoLocked;
    ui.patch("redo",{disabled:redoDisabled,title:summaries.picking?tr("重做来源选择"):redoDisabled&&editor.history.future.length?redoHint:chromeText.redo});
    if(layers){
      const restricted=lockControlsBusy()||desktop&&localSelection(),ids=editor.selectedIds;
      ui.patch("layer-hide",{disabled:restricted||!ids.length});
      ui.patch("layer-show-all",{hidden:!editor.hiddenInEditingScope,disabled:restricted});
      ui.patch("layer-unlock",{hidden:!editor.selectionLocked,disabled:restricted});
      ui.patch("layer-lock",{hidden:ids.length>0&&editor.lockedSelectionCount===ids.length,disabled:!ids.length||restricted});
    }
  }
  updateStatus();

  function editorGuidance(){
    if(textOverlay.singleLine)return tr("Enter 或点别处保存 · Esc 取消");
    if(textOverlay.active)return chromeText.finishText;
    if(paths.polygon)return tr("依次点击顶点，点击起点或按 Enter 闭合，Esc 取消");
    if(drawing)return (paths.points.length===MAX_PATH_VERTICES?chromeText.maxVertices:chromeText.drawPath+keyHint("path-finish",chromeText.finishPath)+chromeText.closePath+keyHint("path-cancel",chromeText.cancel));
    if(paths.inserting)return chromeText.insertHere+keyHint("path-finish",chromeText.midpoint)+keyHint("path-cancel",chromeText.cancel);
    if(editingAnchors)return chromeText.editPath+keyHint("path-insert",chromeText.insertPoint);
    return transformGuidance();
  }

  function transformGuidance(){
    if(editor.draggingObjects&&editor.preview)return (avoidance?null:dragSnapHint());
    if(editor.resizingObject&&box&&box.kind!=="path"&&box.kind!=="text")return (avoidance&&editor.preview?null:resizeHint(box));
    if(editor.resizingText&&box?.kind==="text")return `${chromeText.lineWidth}${Number(box.width.toFixed(2))}${chromeText.release}`;
    if(editor.groupTransform?.resize)return editor.groupTransform.box.width+" × "+editor.groupTransform.box.height+keyHint("cancel",chromeText.cancel);
    if(editor.groupTransform)return (editor.groupTransform.scaling?
      chromeText.scaleGroup+Math.round(editor.groupTransform.scale*100)+chromeText.cancelScale:
      chromeText.rotateGroup+Math.round(editor.groupTransform.angle*180/Math.PI)+chromeText.angleStep);
    if(editor.pathTransforming)return (editor.pathGestureHint??"");
    if(editor.rotating&&box)return `${chromeText.rotate}${Math.round(box.rotation*180/Math.PI)}${chromeText.angleStep}`;
    return inkGuidance();
  }

  function inkGuidance(){
    if(ink.panning)return chromeText.panInk;
    if(stickers.armed)return tr("点击画布放置贴画")+keyHint("cancel",chromeText.exit);
    if(inkArmed)return (inkTools.laser&&!ink.erasing?tr("按住拖动指示，松开后轨迹自动消失"):
      (ink.erasing||inkTools.eraser?chromeText.erase+keyHint("cancel",chromeText.cancel):
      inkTools.tipHint?ui.inkPressure.read().mode==="fixed"?tr("笔压固定，保留笔尖形状"):inkTools.tipHint:
      ui.inkPressure.read().mode==="fixed"?chromeText.fixedWidth:chromeText.pressure)+chromeText.middlePan+(fingerInk?chromeText.finger:chromeText.touch));
    return mindGuidance();
  }

  function mindGuidance(){
    if(mind.armed)return useMindExample?tr("点画布放置可编辑的示例脑图"):lite()?tr("点画布放置脑图，可先选择排列方式"):chromeText.placeMap;
    if(timeline)return chromeText.timeline;
    if(mind.active&&topic?.id===map?.rootId)return chromeText.root;
    if(grid)return chromeText.grid;
    if(mind.active)return chromeText.topic;
    return connectionGuidance();
  }

  function connectionGuidance(){
    if(flow.drop)return chromeText.drop;
    if(flow.pending?.kind==="rebind")return chromeText.bind;
    if(flow.pending?.kind==="new"&&(flow.pending.from.kind==="free"||!flow.pending.from.portId))return chromeText.end+keyHint("cancel",chromeText.cancel);
    if(flow.pending?.kind==="new")return (flow.mode==="connect"?chromeText.connectNode:chromeText.connectFree);
    if(flow.pointer?.action.kind==="new"&&flow.pointer.action.from.kind==="anchor"&&flow.pointer.action.from.portId)return chromeText.snapNode+keyHint("cancel",chromeText.cancel);
    if((flow.pointer?.action.kind==="rebind"||flow.pointer?.action.kind==="new"&&!flow.freeDrawing))return chromeText.snapEnd+keyHint("cancel",chromeText.cancel);
    if(flow.pointer?.action.kind==="waypoint")return chromeText.waypoint+keyHint("cancel",chromeText.cancel);
    if(selectedPin)return chromeText.selectedPoint+(selectedPin.index+1)+keyHint("delete",chromeText.remove)+keyHint("cancel",chromeText.deselect);
    return flowGuidance();
  }

  function flowGuidance(){
    if(flow.freeDrawing&&flow.options.arrow==="end")return chromeText.arrow+keyHint("cancel",chromeText.exit);
    if(flow.freeDrawing&&flow.options.arrow==="none"&&(flow.options.routing==="auto"||flow.paletteTool))return chromeText.line;
    if(flow.freeDrawing)return chromeText.connect+keyHint("cancel",chromeText.exit);
    if(flow.mode==="connect")return (flow.options.arrow==="end"?chromeText.arrowDrag:chromeText.twoEnds)+chromeText.edges+keyHint("cancel",chromeText.exit);
    if(flow.mode)return chromeText.drawShape;
    return selectionGuidance();
  }

  function selectionGuidance(){
    if(editor.selectionLocked)return (editor.lockedSelectionCount===editor.selectedIds.length?chromeText.locked+keyHint("lock",chromeText.unlock):chromeText.includes+editor.lockedSelectionCount+chromeText.lockedCount);
    if(editor.selectedTopics.size&&editor.canGroup)return chromeText.groupMap+keyHint("group",groupLabels.group);
    if(editor.editingGroup)return "";
    if(box?.kind==="group"&&box.resizableGroup)return tr("拖动边或角调整尺寸 · Shift 等比缩放");
    if(editor.doc.flowGroups&&editor.selectedGroup)return (groupPreferences.value.doubleClick==="direct"?tr("双击直接选中元素"):chromeText.transformGroup)+keyHint("enter",groupLabels.enter);
    if(selectedObject?.kind==="connector"&&selectedObject.routing==="orthogonal"&&!editor.selectionLocked)return (selectedObject.waypoints.length?chromeText.waypoints:chromeText.autoRoute);
    return placementGuidance();
  }

  function placementGuidance(){
    if(sectionArmed)return chromeText.placeFrame+keyHint("cancel",chromeText.cancel);
    if(cardArmed==="sticky")return chromeText.placeSticky+keyHint("cancel",chromeText.cancel);
    if(cardArmed)return chromeText.place+(cardArmed==="calculator"?tr("计算卡片"):cardName(cardArmed));
    if(tableTool==="tier")return tr("放置分档榜单")+keyHint("cancel",chromeText.cancel);
    if(tableTool==="todo")return tr("放置待办清单")+keyHint("cancel",chromeText.cancel);
    if(tableTool==="timer")return tr("放置计时器")+keyHint("cancel",chromeText.cancel);
    if(tableTool==="calendar")return chromeText.placeCalendar+keyHint("cancel",chromeText.cancel);
    if(tableTool==="task-gantt")return tr("插入甘特图 · 全板任务")+keyHint("cancel",chromeText.cancel);
    if(tableTool==="gantt")return chromeText.placeGantt+keyHint("cancel",chromeText.cancel);
    if(tableTool==="table")return chromeText.placeTable;
    return objectGuidance();
  }

  function objectGuidance(){
    if(box?.kind==="timer")return (timers?.canEdit(box)?tr("点数字设置时长 · 拖动空白处移动计时器"):tr("拖动空白处移动计时器"));
    if(box?.kind==="calendar")return chromeText.calendar;
    if(box?.kind==="gantt")return tr("点单元格编辑 · 拖任务条改期 · 拖两端调工期 · 拖标题栏移动");
    if(box?.kind==="table")return (tables.range?chromeText.editCell:chromeText.resizeTable);
    if(box?.kind==="section")return chromeText.frameTitle+keyHint("edit",chromeText.editFrame)+chromeText.frameSize;
    if(box?.kind==="text")return chromeText.editText;
    if(box?.kind==="path")return chromeText.transformPath;
    if(box?.kind==="shape"&&isComponent(box))return (android?chromeText.touchWidget:chromeText.moveWidget+(shortcuts().apple?"⌘":"Ctrl")+chromeText.dragWidget);
    if(box?.kind==="shape"&&isTierCard(box))return tr("点档名修改分档 · 拖动项目排序 · 拖空白处移动榜单");
    if(box?.kind==="shape"&&isCard(box))return chromeText.card;
    if(box?.kind==="shape")return chromeText.rename+keyHint("downstream",chromeText.downstream)+chromeText.sizeShape;
    if(box?.kind==="image")return chromeText.image;
    if(selectedObject?.kind==="ink")return chromeText.ink;
    if(selectedObject?.kind==="connector")return chromeText.properties;
    if(box)return chromeText.rotateHint;
    return "";
  }
}
let previousDoc=editor.doc;
let chromeCamera=editor.camera,refreshCameraChrome=false;
let previousDrag=false,writingInk=false;
let holdingExitImages=false;
let paintedLayout:ReadonlyMap<Id,BoardObject>|undefined;
let previousTopics:typeof editor.selectedTopics|undefined;
let previousScope:Id|undefined;
let previousSelection:readonly string[]|undefined,previousLocks=-1,previousVisibility=-1;
cleanups.push(ui.inkPressure.subscribe(()=>{if(inkArmed)updateChrome();}));
cleanups.push(subscribeDefaultFont(()=>{
  root.style.setProperty("--component-font",fontChoice().stack);
  refreshFontPickers(root);
  motion.clear();
  projector.refreshFonts();
  editor.invalidateMarqueeHits();
  lastPick=undefined;scenePatchDirty=true;
  assetPaintChanged();
}));
cleanups.push(bindLatex(ui,()=>{
  projector.refreshMarkdown();
  lastPick=undefined;scenePatchDirty=true;
  textOverlay.card?.refreshFormulas();
  assetPaintChanged();
}));
bindMacMenuUpdates();
function bindMacMenuUpdates(){
  if(mac){
    const syncMenu=()=>{
      if(!document.hasFocus())return;
      const custom=["save",...desktopFileKeys].filter(id=>shortcuts().changed(id));
      void syncMacMenu(language()==="en",custom).catch(()=>{/* A window switch can interrupt the refresh. */});
    };
    cleanups.push(ui.shortcuts.subscribe(syncMenu));
    listen(window,"focus",syncMenu);
    syncMenu();
  }
}
cleanups.push(ui.shortcuts.subscribe(()=>{
  // Refresh mounted property hints without rebuilding a live property draft.
  for(const button of propertyHost.querySelectorAll<HTMLElement>("[data-arrange]")){
    const key=shortcutLabel(button.dataset.arrange!);
    button.title=button.title.split(" · ")[0]+(key?" · "+key:"");
  }
  for(const button of propertyHost.querySelectorAll<HTMLElement>("[data-group-action]")){
    const action=button.dataset.groupAction as GroupAction;
    button.title=groupKey(action)??groupLabels[action];
  }
  updateChrome();
}));
cleanups.push(editor.listen((change,origin)=>{
  syncAttachedContent();
  if(previousDoc!==editor.doc){
    announceBoard?.();
    revealRestoredTopic();
    taskLinks.index.changed(previousDoc,editor.doc,change);
    // Empty sticky notes are already visible before the first keystroke stores them.
    const firstInput=textOverlay.card&&change?.added.includes(textOverlay.card.item.id);
    // Drawing and erasing have motion-only audio, even when those cues are off.
    if(change&&!committingTopic&&!firstInput&&!writingInk)sounds.changed(previousDoc,editor.doc,change,origin);
    if(previousDoc.theme!==editor.doc.theme)syncDrawingTheme();
    transitionScene();
    scenePatchDirty=true;
  }
  syncGestureState();
  publishDocumentChange();
  projector.setHidden(interactionMask??editor.hiddenIds);
  if(previousDoc!==editor.doc||previousVisibility!==editor.visibilityRevision)pins?.changed();
  syncSelectionAndChrome();
  previousTopics=editor.selectedTopics;
  previousVisibility=editor.visibilityRevision;
  previousLocks=editor.lockRevision;previousDoc=editor.doc; previousSelection=editor.selectedIds;
  boardFind?.sync();
  invalidate();

  function syncAttachedContent(){
    if(previousDoc!==editor.doc&&(hasReferences(editor.doc)||hasReferences(previousDoc))){
      const referenceChanged=(id:Id)=>{
        const before=previousDoc.objects[id],after=editor.doc.objects[id];
        return (before?.kind==="attachment"?before.reference?.path:undefined)!==
          (after?.kind==="attachment"?after.reference?.path:undefined);
      };
      if(!change||change.added.some(referenceChanged)||change.updated.some(referenceChanged)||change.removed.some(referenceChanged))
        externalFiles.sync(true);
    }
    if(previousDoc.schemaVersion!==editor.doc.schemaVersion)updateTimerPresence();
    timers?.sync(change);
    webPages.sync(change&&(origin==="undo"||origin==="redo")?[...change.added,...change.updated]:undefined);
  }

  function revealRestoredTopic(){
    if((origin==="undo"||origin==="redo")&&editor.selection){
      const before=previousDoc.objects[editor.selection],after=getMap(editor,editor.selection),ref=mind.selected;
      if(before?.kind==="mindmap"&&after&&before!==after&&
        (before.layout!==after.layout||before.structureOptions!==after.structureOptions||before.fishboneDirection!==after.fishboneDirection||
         ref&&before.topics[ref.topicId]?.branchStructure!==after.topics[ref.topicId]?.branchStructure)){
        revealMindLayout(ref&&ref.mapId===after.id&&after.topics[ref.topicId]?ref:{mapId:after.id,topicId:after.rootId});
      }else if(before?.kind==="mindmap"&&after&&ref?.mapId===after.id&&before.topics[ref.topicId]?.side!==after.topics[ref.topicId]?.side){
        avoidMindControls(ref);
      }
    }
  }

  function transitionScene(){
    // Large aligned runs retain only visible poses. Animate those tracks
    // while publishing the complete change to history and persistence.
    const visible=avoidance?.displayed;
    const movement=change&&change.updated.length>512&&visible?.size&&visible.size<=512&&
      !change.added.length&&!change.removed.length?{...change,updated:[...visible.keys()]}:change;
    const animate=movement&&movement.added.length+movement.updated.length+movement.removed.length<=512&&
      !outlineEditor.active&&previousDoc.id===editor.doc.id&&motionAllowed()&&!viewportPaused&&width&&height;
    const old=animate?motion.capture(movement,id=>projector.group(id,scenePatch),id=>projector.paintOrder(id)):undefined;
    if(sceneDoc!==editor.doc){
      if(openingProjection){
        projector.usePrepared(openingProjection,editor.doc);
        openingProjection=undefined;
      }else projector.update(editor.doc,change);
      sceneDoc=editor.doc;
    }
    if(old&&movement){
      const region=rectBetween(screenToWorld({x:-32,y:-32},editor.camera),screenToWorld({x:width+32,y:height+32},editor.camera));
      motion.transition(previousDoc,editor.doc,movement,old,id=>projector.group(id),region,performance.now(),
        previousDrag&&!avoidance?.displayed,writingInk,committingTopic,avoidance?.displayed??paintedLayout,
        !!avoidance,mind.releasing);
    }else motion.clear();
  }

  function syncGestureState(){
    if(avoidance&&(!editor.preview||previousDoc!==editor.doc))avoidance.reset();
    previousDrag=Boolean(editor.preview||paths.preview);
    if(previousDoc!==editor.doc||previousSelection!==editor.selectedIds||previousLocks!==editor.lockRevision||
      previousVisibility!==editor.visibilityRevision||!wholePathMode()||editor.busy)downstream.cancel();
    tables.sync();
    if(previousDoc!==editor.doc||previousSelection!==editor.selectedIds||previousLocks!==editor.lockRevision||previousVisibility!==editor.visibilityRevision)
      ganttSelection.sync();
    if(publishingProperty(editor)&&mountedEditingTarget.startsWith("pin:")&&editor.selection)
      flow.selectWaypoint(editor.selection,Number(mountedEditingTarget.slice(4)));
    paths.sync(writingInk,publishingProperty(editor));mind.sync();
  }

  function publishDocumentChange(){
    if (previousDoc!==editor.doc) {
      dismissWelcome();
      original?.changed();
      recovery?.changed();
      if(desktopFiles)desktopNamingId=desktopNamingNode(editor.doc,desktopNamingId)?.id;
      desktopEdited();
      savedHint=undefined;
      vault.retain(referencedAssetIds(editor));
      const activeAssets=new Set(Object.keys(editor.doc.assets)),departing=motion.departingImageAssets;
      holdingExitImages=false;
      for(const id of departing)if(!activeAssets.has(id)){holdingExitImages=true;activeAssets.add(id);}
      imageCache.retain(activeAssets);animations.retain(editor.doc);
    }
  }

  function syncSelectionAndChrome(){
    const scopeChanged=previousScope!==editor.editingGroup;
    if(scopeChanged){
      if(previousDoc===editor.doc)sounds.cue(editor.editingGroup?"edit":"finish");
      previousScope=editor.editingGroup;
      priorPaint=undefined;lastPick=undefined;flow.clearHover();
    }
    if(scopeChanged||editor.editingGroup&&previousDoc!==editor.doc)syncIsolation();
    const changedSelection=scopeChanged||previousSelection!==editor.selectedIds||previousTopics!==editor.selectedTopics||previousLocks!==editor.lockRevision||previousVisibility!==editor.visibilityRevision;
    // Keep the camera synchronous for hit tests, but refresh toolbars once per displayed frame.
    refreshCameraChrome=chromeCamera!==editor.camera&&!change&&!changedSelection&&previousDoc===editor.doc;
    chromeCamera=editor.camera;
    if(!refreshCameraChrome)updateChrome();
    if(changedSelection||previousDoc!==editor.doc&&!publishingProperty(editor))updateSelectionControls(change);
    else if(previousDoc!==editor.doc){
      updateLayers(change);
      if(desktop&&mindPanelAvailable)syncPropertyHeading();
    }
  }
}));
function updateScene(){
  const changed=sceneDoc!==editor.doc;
  if(changed){projector.update(editor.doc);sceneDoc=editor.doc;}
  projector.setHidden(interactionMask??editor.hiddenIds);
  const raw=picturePreview??paths.preview??editor.preview;
  const preview=avoidance&&raw&&raw===editor.preview?avoidance.preview(raw,performance.now(),!!motionAllowed(),visibleWorld(editor.camera)):raw;
  const revealed=taskLinks.pick.revealed??boardFind?.revealed??mind.revealed;
  const windowed=editor.groupTransform&&preview&&preview.ids.length>=64&&!motion.active;
  if(windowed&&(previewWindow?.camera!==editor.camera||previewWindow.width!==width||previewWindow.height!==height))scenePatchDirty=true;
  if(changed||scenePatchDirty||scenePreview!==preview||lastSceneDraft!==mindDraft||lastRevealed!==revealed){
    applyOverlay();
    scenePreview=preview;lastSceneDraft=mindDraft;lastRevealed=revealed;scenePatchDirty=false;
  }

  function previewOverlay(){
    // Keep paused projections visible during navigation and ordinary edits. A
    // large lazy translation still takes precedence over materializing its objects.
    const playback=!preview||preview.ids.length<64?scriptedCanvas:undefined;
    const objects=motion.objects.size||playback?new Map([...motion.objects,...(playback?.objects??[]),...(preview?.objects??[])]):preview?.objects;
    const moving=revealed&&objects?.get(revealed.id);
    const shown=mindDraft?mind.displayMap(mindDraft.map,mindDraft.topicId):moving?.kind==="mindmap"?mind.displayMap(moving):revealed;
    const override:SceneOverride|undefined=shown?{objects:new Map(objects).set(shown.id,shown),extra:mindDraft&&!mindDraft.before?[shown.id]:[]}:
      objects&&(motion.objects.size||playback)?{...preview,objects}:preview;
    return {playback,override};
  }

  function applyOverlay(){
    const {playback,override}=previewOverlay();
    const previousPatch=scenePatch;
    previewWindow=windowed?{camera:editor.camera,width,height}:undefined;
    const region=windowed?rectBetween(screenToWorld({x:-32,y:-32},editor.camera),screenToWorld({x:width+32,y:height+32},editor.camera)):undefined;
    scenePatch=projector.overlay(motion.topics.active?{objects:override?.objects??new Map(),extra:override?.extra,topicLayouts:motion.topics.layouts}:override,region);
    if(playback?.hidden.size){
      const filtered=new Map(scenePatch);
      for(const id of playback.hidden){
        if(preview?.objects.has(id))continue;
        const group=filtered.get(id);
        if(group)filtered.set(id,{...group,items:[],picks:[]});
      }
      scenePatch=filtered;
    }
    if(editor.marquee&&(changed||previousPatch!==scenePatch))editor.invalidateMarqueeHits();
  }
}
function visibleWorld(camera:Camera){
  return {min:screenToWorld({x:0,y:0},camera),max:screenToWorld({x:width,y:height},camera)};
}
function prepareObjectDrag(ids:readonly Id[],camera:Camera,copy:boolean):DragSetup|undefined{
  const region=visibleWorld(camera);
  if(copy){
    if(lite()&&advancedSelection(ids)){proHint();return;}
    try{
      const copies=prepareDragCopies(editor,ids,vault);
      return copies?projector.prepareCopyDrag(copies,region,camera.zoom):undefined;
    }catch(error){clipboardFailure(tr("无法复制所选对象"),error);return;}
  }
  const ready=preparedDrag;
  if(ready?.setup&&ready.doc===editor.doc&&ready.camera===camera&&ready.visibility===editor.visibilityRevision&&
    !motion.active&&!scenePatch.size&&ids.length===ready.ids.length&&ids.every((id,i)=>id===ready.ids[i])){
    if(ready.frame!==undefined)cancelAnimationFrame(ready.frame);
    preparedDrag=undefined;
    const plan=ready.setup.plan;
    interactionRasterKey=plan;
    translationCandidates={plan,doc:ready.doc,visibility:ready.visibility,layer:ready.layer};
    return ready.setup;
  }
  return projector.prepareDrag(ids,region,camera.zoom,undefined,motion.objects,scenePatch);
}
function dragAlt(event:MouseEvent|KeyboardEvent){
  return event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.getModifierState?.("AltGraph");
}
function bypassAlignment(event:MouseEvent|KeyboardEvent){
  return !editor.draggingCopies&&dragAlt(event);
}
function flowCandidates(bounds:Rect){
  updateScene();
  // Binding always uses document IDs, with live topic rows during reflow.
  return inScope(projector.query(bounds,motion.topics.active?scenePatch:undefined)).map(({id})=>id);
}
function displayPatch(){
  updateScene();
  return scenePatch;
}
function hitCanvasMarquee(box:Rect,topics:Map<Id,Set<Id>>,rule:MarqueeRule){
  return projector.marquee(box,topics,rule,editor.editingGroup,displayPatch());
}
function visibleScene(selected:readonly string[],patch?:ReadonlyMap<Id,DrawGroup>){
  const rect=rectBetween(screenToWorld({x:-32,y:-32},editor.camera),screenToWorld({x:width+32,y:height+32},editor.camera));
  const scene=projector.query(rect,patch??displayPatch(),selected);
  const previewMap=taskLinks.pick.revealed;
  if(previewMap)return scene.filter(group=>group.id===previewMap.id);
  return erasedInk.size?scene.filter(group=>!erasedInk.has(group.id)):scene;
}
function selectionBox(){
  // Idle Connect permits box handles; a pending line owns its gesture.
  const ids=editor.draggingObjects&&editor.preview?editor.preview.ids:editor.selectedIds;
  if(multiSelect||!wholePathMode()||desktopProperties?.detail||flow.selectedWaypoint||ganttSelection.current||tables.range||dayEditor.active||activeNote())return;
  const group=editor.transformableGroup;
  if(group&&!flow.mode&&!editor.draggingObjects){
    const frame=editor.groupFrame(group,()=>projector.selectedBounds(ids));
    if(frame)return {...frame,id:group,kind:"group" as const,resizableGroup:!!wireframeInfo(editor.doc,group)};
  }
  if(ids.length!==1||editor.isLocked(ids[0])||editor.selectedGroup)return;
  const id=ids[0];
  const preview=picturePreview??avoidance?.displayFeedback?.preview??editor.preview;
  const item=preview?.objects.get(id)??motion.objects.get(id)??objectById(editor.doc,id);
  if(isGantt(item))return chartFor(editor,item);
  if(resizable(item))return isNodeBox(item)?view.selectionNode(item):item;
  if(item?.kind==="text"&&!flow.mode)return {...item,...textFrame(item)};
  if(item?.kind==="path"){
    const frame=pathFrame(item);
    return {id,kind:item.kind,...(editor.pathGestureBox??pathHandleBox(frame,editor.camera)),outline:pathStrokeBox(frame,item.strokeWidth),contour:frame};
  }
}
function boxHandleAt(screen:Point,touch=false,shift=false,allowDivider=true,pen=false):BoxHandle|undefined{
  if(flow.working)return;
  const item=selectionBox();
  if(flow.mode==="connect"&&(item?.kind!=="shape"||isCard(item)))return;
  if(item?.kind==="group"){
    if(hitRotationHandle(item,editor.camera,screen,touch))return {id:item.id,rotate:true,groupBox:item};
    const corner=hitResizeHandle(item,editor.camera,screen,touch)??hitResizeSide(item,editor.camera,screen,touch);
    return corner?{id:item.id,corner,lockRatio:!item.resizableGroup||shift,groupBox:item}:undefined;
  }
  const handle=objectHandle();
  if(handle)return handle;
  return dividerHandle();

  function objectHandle():BoxHandle|undefined{
    if(item&&isNodeBox(item)){
      const {control}=nodeProbe(item,editor.camera,screen,touch||pen);
      if(control==="rotate")return {id:item.id,rotate:true};
      if(control)return {id:item.id,corner:control,lockRatio:!!item.imageSettings?.only||shift&&!isResizeSide(control)};
    }else if(item?.kind==="text"){
      const textEdge=hitTextWidthGrip(item,editor.camera,screen,touch,{width,height});
      if(textEdge)return {id:item.id,textEdge};
    }else if(item){
    if(item.kind!=="table"&&item.kind!=="calendar"&&item.kind!=="timer"&&item.kind!=="gantt"&&item.kind!=="section"&&item.kind!=="attachment"&&hitRotationHandle(item,editor.camera,screen,touch))return {id:item.id,rotate:true};
      const corner=hitResizeHandle(item,editor.camera,screen,touch);
      if(corner)return {id:item.id,corner,lockRatio:shift||(item.kind==="image"&&item.lockAspect!==false)};
    }
    if(item&&!isNodeBox(item)){
      const side=hitResizeSide(item,editor.camera,screen,touch);
      if(side)return {id:item.id,corner:side,lockRatio:false};
    }
  }

  function dividerHandle():BoxHandle|undefined{
    if(!allowDivider||shift||editor.doc.schemaVersion<6||editor.selectedIds.length>1||!wholePathMode())return;
    const {near,point,hit}=pickArea(screen,touch),front=hit?.group.id;
    for(let i=near.length-1;i>=0;i--){
      const id=near[i].id,table=editor.doc.objects[id];
      if(table?.kind==="table"&&!editor.groupAt(id)&&(!touch||editor.selection===id)&&!editor.isLocked(id)){
        const divider=hitTableDivider(table,point,(touch?9:5)/editor.camera.zoom);
        if(divider)return {id,divider};
      }
      // The outermost divider also responds just outside the table, up to any object above it.
      if(id===front)break;
    }
  }
}
function handleCursor(handle:BoxHandle):string{
  if("divider" in handle)return handle.divider.axis==="row"?"row-resize":"col-resize";
  if("rotate" in handle)return "grab";
  const box=selectionBox();
  if("textEdge" in handle)return textWidthCursor(box?.rotation??0);
  if(isResizeSide(handle.corner))return textWidthCursor((box?.rotation??0)+("ns".includes(handle.corner)?Math.PI/2:0));
  if(box&&isNodeBox(box))return textWidthCursor(box.rotation+(handle.corner==="nw"||handle.corner==="se"?1:-1)*Math.PI/4);
  if(box?.kind!=="path"&&box?.kind!=="group")return handle.corner==="nw"||handle.corner==="se"?"nwse-resize":"nesw-resize";
  const corner=cornerPoint(box,handle.corner);
  const angle=Math.atan2(corner.y-box.at.y-box.height/2,corner.x-box.at.x-box.width/2);
  return ["ew-resize","nwse-resize","ns-resize","nesw-resize"][(Math.round(angle/(Math.PI/4))+4)%4];
}
function nodeFeedback():NodeFeedback|undefined{
  if(downstream.scope||editor.marquee||editor.selectedIds.length!==1||editor.busy&&!editor.resizingObject)return;
  const box=selectionBox();
  if(!box||!isNodeBox(box))return;
  const touch=flow.touchControls;
  if(editor.resizingObject)return {box,touch,hot:editor.activeResizeHandle,turn:false,resizing:true};
  const near=hoverPoint&&nodeProbe(box,editor.camera,hoverPoint,touch);
  return {box,touch,hot:near?.control,turn:touch||!!near?.turn,resizing:false};
}
function pointerOutline():HoverOutline|undefined{
  if(taskLinks.pick.active||!hoverPoint||editor.busy||editor.tool!=="select"||space||reopening||inkArmed||textArmed||textOverlay.active||
    paths.mode||mind.armed||mind.pointer||flow.working||flow.mode&&flow.mode!=="connect"||downstream.scope)return;
  const hit=pickArea(hoverPoint,false).hit;
  if(!hit)return;
  if(editor.selection===hit.group.id&&editor.selectedIds.length===1){
    const selected=selectionBox();
    if(selected&&isNodeBox(selected))return;
  }
  const id=editor.groupAt(hit.group.id),visibility=editor.visibilityRevision;
  if(id&&id!==editor.editingGroup){
    const members=groupUnit(editor.doc,id);
    if(editor.selectedGroup===id||editor.selectedIds.includes(hit.group.id))return;
    return {owner:members,visibility,parts:()=>{
      const bounds=projector.selectedBounds(members,scenePatch);
      if(!bounds)return [];
      const {min,max}=bounds;
      return [{bounds,picks:[{shape:"rect",box:{at:min,width:max.x-min.x,height:max.y-min.y,rotation:0}}]}];
    }};
  }
  return {owner:hit.group,topic:hit.topicId,visibility,parts:()=>[hitOutline(hit,editor.camera.zoom)]};
}
function flowFeedback(){
  return multiSelect||flow.shapeTool||downstream.scope||editor.marquee||paths.mode||inkArmed||textArmed||textOverlay.active||editor.preview||editor.draggingObjects||editor.resizingObject||editor.rotating||motion.objects.size&&!flow.working||space||editor.tool==="hand"||mind.active||mind.armed?
    undefined:flow.decor({width,height});
}
function passiveFlow(){return !flow.mode&&!flow.working;}
function requestPointerFeedback(){
  if(viewportPaused)return;
  frameDebug?.meter.request();
  requestDisplay();
}
function invalidate(){
  if(lifetime.signal.aborted)return;
  previewWarmup.cancel();
  repaintMain=true;
  if(viewportPaused)return;
  frameDebug?.meter.request();
  if(!flushingPreview)requestDisplay();
}
function flushPointerPreview(){
  const move=pendingPreview;
  pendingPreview=undefined;
  if(move&&editor.previewsOnFrame(move.id))editor.move(move.id,move.point,move.snap,move.bypass);
}
function displayFrame(timestamp:number,firstFrame=false){
    if(paintStartupPreview())return;
    const debug=frameDebug;
    if(deferFrame())return;
    const traceStart=performance.now();
    const animatingZoom=zoomMotion.active;
    flushFrameInput();
    const frameRequest=debug?.meter.started();
    const large=editor.doc.order.length>=120;
    const {dpr,sameZoom,panning,scale,scaledPreview}=frameResolution();
    const {imageArea,frameDamage}=consumeFrameDamage();
    if(paintPointerOnly())return;
    const sharpen=beginPaint();
    const translation=editor.dragTranslation;
    if(!translation)translationCandidates=undefined;
    const layer=translationLayer();
    const movingIds=layer?.ids;
    if(!movingIds)updateScene();
    const {marquee,ranges,copying,selected,editing}=frameSelection();
    const paintedImages=new Set<Id>();
    const proposed=downstream.poses;
    paintedLayout=proposed&&new Map(proposed.map(item=>[item.id,item]));
    const flowDecor=taskLinks.pick.active||boardFind?.active?undefined:flowFeedback(),passive=passiveFlow();
    const outlined=outlinedSelection();
    const {mindDecor,resize,guides}=frameHandles();
    const camera=editor.camera,old=priorPaint;
    const stable=!!old&&samePaintSurface();
    const cameraChanged=old?.camera!==camera;
    const moving=stable&&cameraChanged;
    const fileView={min:screenToWorld({x:0,y:0},camera),max:screenToWorld({x:width,y:height},camera)};
    syncFileViewport();
    const summaryDecor=boardFind?.active?undefined:summaries.decor;
    const simpleContent=canReuseContent();
    const {dragSurface,canDamage}=damageCapabilities();
    const staticImages=canRepairImages();
    let missing:ImageDamage|undefined;
    const cachedBitmap=(image:Id,owner:Id)=>animations.frame(owner,image)??imageCache.get(image);
    const sampleBitmap=(image:Id,owner:Id,box?:Box)=>{
      // Selection, shadows and the scene query margin can extend past the actual viewport.
      if(box&&boxIntersectsRect(box,fileView))paintedImages.add(image);
      const bitmap=cachedBitmap(image,owner);
      if(!bitmap&&box&&staticImages)(missing??=new ImageDamage(camera,width,height,ratio)).missing(image,box);
      return bitmap;
    };
    invalidateRaster();
    const traceScene=debug?performance.now():0;
    let content:ReturnType<CameraRaster["paint"]>,damage:Rect|undefined;
    const {snapshot,whole}=overviewSnapshot();
    let selectionCamera:Camera|undefined;
    const interactionKey=interactionRasterOwner();
    syncInteractionCache();
    let usedRaster=cameraRaster,extraRasterGroups=0;
    paintInteractionLayers();
    if(movingIds&&!content){selectionCamera=undefined;updateScene();}
    // On large displays, interleaving pan and zoom must not switch back to a
    // full repaint of every visible image and glyph on each pan sample.
    const wide=width*height*ratio*ratio>=3_500_000;
    const measured=motionCost.active(traceStart);
    const cacheView=shouldCacheMotion();
    paintMovingViewport();
    const traceCache=debug?performance.now():0;
    const imageRepair=findImageRepair();
    restoreImageReferences();
    const partialAnimation=frameDamage&&isAnimationOnly();
    limitAnimationDamage();
    const {visible,displayed}=projectFrame();
    placeTimers();
    placeWebPages();
    const zooming=settleViewport();
    let objects=cachedOverview();
    if(canSnapshotOverview()&&!paintOverview())return;
    resizePaintSurface();
    const traceQuery=debug?performance.now():0;
    const {calendar,selectedDay,painted,isolation}=frameAppearance();
    const {frame,traceCanvas}=drawMeasuredFrame();
    if(finishAnimationFrame())return;
    const costlyView=isCostlyView();
    rememberFrame();
    warmMotionCache();
    updateImageCache();
    placeAnimatedImages();
    placePointerOverlays();
    placeFrameActions();
    placeFrameNotes();
    recordFrameTrace();
    scheduleNextFrame();

  function paintStartupPreview():boolean{
    if(startupPreview){
      // Read-only while the worker verifies the originals. Keep the live document intact.
      const groups=startupPreview.projection.all();
      const camera=startupPreview.view?viewCamera(startupPreview.view,width,height):fitCanvas(groups,canvasViewport());
      if(firstFrame)present(()=>showZoom(camera.zoom));else showZoom(camera.zoom);
      view.setDrawingTheme(startupPreview.theme);
      try{view.draw(groups,camera);}
      finally{view.setDrawingTheme(editor.doc.theme);}
      return true;
    }
    return false;
  }

  function deferFrame():boolean{
    // A hidden workbench has no animation frames until Windows shows it.
    if(!firstFrame){
      if(viewportPaused)return true;
      if(debug&&!debug.pace.ready(Number.isFinite(timestamp)?timestamp:performance.now())){requestDisplay();return true;}
    }
    return false;
  }

  function consumeFrameDamage(){
    // Cancelling the flight can leave only a pointer update queued.
    if(dpr!==ratio||scale!==displayRatio)repaintMain=true;
    const decoded=priorPaint?.missing?.take();
    // A timer or animated frame has independent invalidation and placement work.
    if(decoded&&animationDamage)repaintMain=true;
    const imageArea=repaintMain?undefined:decoded;
    const frameDamage=repaintMain?undefined:animationDamage;
    animationDamage=undefined;
    return {imageArea,frameDamage};
  }

  function paintPointerOnly():boolean{
    if(!repaintMain&&!frameDamage&&!imageArea){
      const decor=passiveFlow()?flowFeedback():undefined;
      const updated=pointerFeedback.draw(pointerOutline(),decor,editor.camera,activeTheme,width,height,ratio,nodeFeedback());
      const preview=Boolean(decor?.draft&&decor.arrow);
      if(passiveFlow()&&hoveringConnection!==preview){hoveringConnection=preview;placeOverlay(preview);}
      if(updated)debug?.meter.rendered(timestamp,frameRequest,debug.pace.expectedGap());
      return true;
    }
    return false;
  }

  function beginPaint(){
    repaintMain=false;
    previewWarmup.cancel();
    const sharpen=sharpenNext;
    sharpenNext=false;
    if(motion.active&&motion.tick(Number.isFinite(timestamp)?timestamp:performance.now()))scenePatchDirty=true;
    ratio=dpr;
    return sharpen;
  }

  function samePaintSurface(){
    return old?.doc===editor.doc&&old.visibility===editor.visibilityRevision&&old.width===width&&old.height===height&&
      old.ratio===ratio&&old.theme===activeTheme;
  }

  function damageCapabilities(){
    const dragSurface=simpleContent&&!editor.marquee&&!mindDecor?.range?.length&&!mindDecor?.drag;
    const canDamage=dragSurface&&!guides?.length;
    return {dragSurface,canDamage};
  }

  function invalidateRaster(){
    if(!stable){
      cameraRaster.clear(old?.doc.id===editor.doc.id&&old.theme===activeTheme&&old.doc.theme===editor.doc.theme);
      motionCost.reset();
    }
    else if(old.patch!==scenePatch)cameraRaster.clearPositions();
  }

  function overviewSnapshot(){
    const snapshot=stable&&!vault.hasAnimations&&!filesOnCanvas.hasFrames?old.snapshot:undefined;
    // Returning to the exact overview after a zoom burst also avoids a second
    // full-pressure ink pass. Allow only roundoff in the camera's CSS offsets.
    const whole=snapshot&&simpleContent&&!scenePatch.size&&snapshot.camera.zoom===camera.zoom&&
      Math.abs(snapshot.camera.offset.x-camera.offset.x)<1e-7&&Math.abs(snapshot.camera.offset.y-camera.offset.y)<1e-7?snapshot:undefined;
    return {snapshot,whole};
  }

  function interactionRasterOwner(){
    return large&&simpleContent&&!scenePatch.size&&marquee?marqueeRasterKey:movingIds?translation!.plan:undefined;
  }

  function shouldCacheMotion(){
    return measured||old?.costlyView&&(wide||old.camera.zoom!==camera.zoom);
  }

  function findImageRepair(){
    if(!content||!moving||panning)lastZoomRaster=-Infinity;
    findDragDamage();
    const imageRepair=imageArea&&staticImages&&stable&&!cameraChanged&&!content&&!damage?
      old.missing?.resolve(imageArea,projector,activeTheme):undefined;
    return imageRepair;
  }

  function isAnimationOnly(){
    // A timed image frame changes no geometry. Repaint its bounds with the original stacking order.
    return stable&&!cameraChanged&&!content&&!damage&&!motion.active&&!editor.busy;
  }

  function cachedOverview(){
    // At overview scale the entire board may fit on screen. Keep its exact
    // pixels separate from the grid so even an immediate Select All + drag
    // needs no geometry replay. Never shift a clipped or animated snapshot.
    let objects=!scaledPreview&&!content&&!damage&&!editor.preview?whole?.pixels:undefined;
    if(objects&&whole)for(const id of whole.assets)paintedImages.add(id);
    return objects;
  }

  function resizePaintSurface(){
    // Resizing clears the surface. Retain the last frame until the new one
    // is ready, including when sharpObjects yields during a large redraw.
    if(width&&height&&scale!==displayRatio){
      displayRatio=scale;
      view.size(width,height,scale);
    }
  }

  function drawMeasuredFrame(){
    // Sample actual full draws even with the FPS panel disabled. A slow input,
    // layout or idle gap is not a reason to lower rendering quality.
    const measureDraw=!large&&stable&&!scaledPreview&&!objects&&!content&&!damage&&
      (moving&&canDamage&&!scenePatch.size&&!editor.preview||dragSurface&&editor.draggingObjects&&editor.preview);
    const drawStart=measureDraw?performance.now():0;
    const frame=paintCanvas();
    const traceCanvas=debug||measureDraw?performance.now():0;
    if(measureDraw)motionCost.record(traceCanvas,traceCanvas-drawStart);
    else if(measured&&(content&&moving||damage&&editor.draggingObjects))motionCost.reused(traceStart);
    return {frame,traceCanvas};
  }

  function finishAnimationFrame():boolean{
    if(partialAnimation){
      pointerFeedback.draw(pointerOutline(),passive?flowDecor:undefined,editor.camera,activeTheme,width,height,ratio,nodeFeedback());
      debug?.meter.rendered(timestamp,frameRequest,debug.pace.expectedGap());
      return true;
    }
    return false;
  }

  function isCostlyView(){
    // Base the decision on the last complete visible scene. Cached and partial
    // paints see only a subset of the images and text in that scene.
    return !large&&(content||damage?!!old?.costlyView:view.paintedCardCharacters>=512||wide&&paintedImages.size>=8);
  }

  function placeFrameNotes(){
    // These controls need a full scene query and occlusion tests. Restore them
    // with the sharp frame as soon as the camera comes to rest.
    if(content)elementNoteBubbles.clear();
    else placeCanvasNotes(damage?undefined:displayed);
    if(menuDrop)placeArrange();
  }

    function flushFrameInput(){
      flushingPreview=true;
      try{
        flushPointerPreview();
        if(zoomMotion.active){
          if(navigatingLocked())zoomMotion.cancel();
          else editor.setCamera(zoomMotion.step(editor.camera,performance.now()));
          if(zoomMotion.active)requestDisplay();
        }
      }finally{flushingPreview=false;}
      if(refreshCameraChrome){refreshCameraChrome=false;updateChrome();}
      laser.sync(editor.camera,width,height);
      timelineFeedback.draw(mind.pointer,hoverPoint,editor.camera,mind.pointer?.timeline?unobstructedWidth():width,height,map=>!reopening&&
        getMap(editor,map.id)===map&&!editor.isLocked(map.id)&&!editor.isHidden(map.id)&&!editor.groupAt(map.id));
    }

    function frameResolution(){
      // Keep the document caches, input and overlays at native scale. Only the
      // main display surface may use a temporary resolution during navigation.
      const dpr=window.devicePixelRatio||1;
      cameraRaster.setViewportPixels(width*height*dpr*dpr,android);
      const navigating=!!priorPaint&&priorPaint.camera!==editor.camera&&priorPaint.doc===editor.doc&&
        priorPaint.width===width&&priorPaint.height===height&&dpr===ratio&&!firstFrame&&
        !ink.drawing&&!editor.preview&&(!editor.busy||editor.navigating);
      // A smooth flight has an exact final sample. Restore it without waiting for wheel idle.
      const landed=animatingZoom&&!zoomMotion.active;
      // A trackpad can interleave short translation bursts with pinch samples.
      // Keep the zoom surface through those gaps. A pointer drag, a settled
      // frame or sustained scrolling must immediately take the native path.
      const sameZoom=priorPaint?.camera.zoom===editor.camera.zoom&&!animatingZoom;
      const panning=sameZoom&&(editor.navigating||traceStart-lastZoomRaster>=60);
      const scale=cameraResolution.scale(width*height,dpr,navigating&&!landed&&!panning,zoomMotion.active&&!large,
        timestamp,traceStart);
      const scaledPreview=scale!==dpr;
      return {dpr,sameZoom,panning,scale,scaledPreview};
    }

    function translationLayer(){
      // Hit tests and commits still use live geometry. Rigid layers can instead
      // draw their committed geometry and selection outline at a shared offset.
      return !editor.editingGroup&&translation&&editor.preview?.ids.length===translation.plan.movers.length&&!motion.active&&!paths.mode&&!mindDraft&&!mind.revealed&&!mind.pointer&&
        !ink.drawing&&!textOverlay.active&&!flow.mode&&!downstream.patch&&!scenePatch.size&&
        !editor.selectedTopics.size&&!vault.hasAnimations&&priorPaint?.camera===editor.camera&&
        typeof OffscreenCanvas!=="undefined"&&(!avoidance||avoidance.canTranslate(editor.preview,translation))?movingLayer(translation.plan):undefined;
    }

    function frameSelection(){
      const marquee=editor.marqueeSelection(hitCanvasMarquee),ranges=marquee?.topics??editor.selectedTopics;
      const copying=editor.draggingCopies&&Boolean(editor.preview);
      // Keep the last stroke or connector available for copy and undo while drawing.
      const selected=taskLinks.pick.active||boardFind?.active||inkArmed||ink.drawing||flow.mode==="connect"||textOverlay.active||mind.active&&!copying&&!marquee?[]:(editor.preview?.ids??marquee?.ids??editor.selectedIds);
      const nodeEditing=!!textOverlay.nodeBox;
      const editing=mindDraft?{objectId:mindDraft.map.id,topicId:mindDraft.topicId,nodeEditing}:
        textOverlay.id?{objectId:textOverlay.id,cell:tables.editing,card:Boolean(textOverlay.card),nodeEditing}:undefined;
      return {marquee,ranges,copying,selected,editing};
    }

    function outlinedSelection(){
      // Endpoint rings already indicate a single editable connector, even on a diagonal.
      const endpoints=!marquee&&selected.length===1&&flowDecor?.markers.some(mark=>mark.kind==="endpoint");
      const connecting=flow.working&&selected.length===1&&editor.doc.objects[selected[0]]?.kind==="shape";
      return endpoints||connecting||!marquee&&(tables.range||ganttSelection.current||dayEditor.active||paths.mode==="anchors")?[]:ranges.size?selected.filter(id=>!ranges.has(id)):selected;
    }

    function frameHandles(){
      const topics=picturePreview||taskLinks.pick.active||boardFind?.active||textOverlay.active||copying||inkArmed||ink.drawing?undefined:mind.decor(marquee?.topics??visibleBranch());
      const mindDecor=motion.topics.decorate(topics,Number.isFinite(timestamp)?timestamp:traceStart,!!motionAllowed());
      const resize=taskLinks.pick.active||boardFind?.active||downstream.scope||editor.marquee||ink.drawing?undefined:selectionBox();
      const guides=displayedGuides();
      if(frameSnapHint&&editor.preview){
        const caption=editor.draggingObjects?dragSnapHint():resize?resizeHint(resize):"";
        ui.patch("flow-help",{hidden:!caption,caption});
      }
      return {mindDecor,resize,guides};
    }

    function syncFileViewport(){
      rescueMarkers?.update?.(projector.query(fileView,scenePatch),camera,id=>movingIds?.has(id)?translation?.delta:undefined);
      timers?.viewChanged(fileView);
      if(filesOnCanvas.hasFrames){
        if(moving)movingFiles=true;
        // Even a cached pan or a partial object drag can take a file out of view.
        if(moving||scenePatch.size||movingIds)filesOnCanvas.cull(fileView,camera.zoom*ratio,id=>{
          const group=projector.group(id,scenePatch),box=group?.filePreview;
          if(!box||!translation||!movingIds?.has(id))return group;
          const {x,y}=translation.delta;
          return {...group,filePreview:{...box,at:{x:box.at.x+x,y:box.at.y+y}}};
        });
      }
    }

    function canReuseContent(){
      return !summaryDecor&&!taskLinks.pick.active&&!editor.editingGroup&&!nativeFaces.size&&!todoFaces.size&&!motion.active&&!editing&&!paths.mode&&!ink.drawing&&!erasedInk.size&&!mind.pointer&&
        (passive||!flowDecor)&&!downstream.patch;
    }

    function canRepairImages(){
      return canDamage&&!moving&&!scaledPreview&&!editor.busy&&!editor.preview&&!scenePatch.size&&
        !selected.length&&!resize&&!mindDecor?.selected&&!ink.preview&&!vault.hasAnimations&&!filesOnCanvas.hasFrames;
    }

    function syncInteractionCache(){
      if(!stable||cameraChanged||interactionKey!==interactionRasterKey||
        preparedDrag&&(preparedDrag.ids!==editor.selectedIds||scenePatch.size||!simpleContent))clearInteractionRaster();
      interactionRasterKey=interactionKey;
    }

    function paintInteractionLayers(){
      if(interactionKey){
        cameraRaster.clear();
        const underlay=stationaryRaster.paint(camera,width,height,ratio,activeTheme,region=>{
          if(layer&&layer.ids.size+layer.foreground.size===editor.doc.order.length)return [];
          const scene=rasterGroups(region);
          return layer?scene.filter(group=>!layer.ids.has(group.id)&&!layer.foreground.has(group.id)):scene;
        },cachedBitmap);
        if(layer&&translation&&underlay){
          const offset=worldToScreen(translation.delta,camera);
          selectionCamera={offset,zoom:camera.zoom};
          const pixels=whole&&layer.ids.size===editor.doc.order.length?whole.pixels:undefined;
          const paint:typeof content=pixels?context=>{
            context.drawImage(pixels,offset.x-camera.offset.x,offset.y-camera.offset.y,pixels.width/ratio,pixels.height/ratio);
            return [];
          }:dragRaster.paint(selectionCamera,width,height,ratio,activeTheme,region=>
            rasterGroups(region,layer.ids),cachedBitmap);
          const above=layer.foreground.size?foregroundRaster.paint(camera,width,height,ratio,activeTheme,region=>
            rasterGroups(region,layer.foreground),cachedBitmap):undefined;
          if(paint&&(!layer.foreground.size||above)){
            content=context=>{const sections=underlay(context);paint(context);above?.(context);return sections;};
            usedRaster=dragRaster;extraRasterGroups=stationaryRaster.queriedGroups+foregroundRaster.queriedGroups;
          }
        }else if(underlay){
          content=underlay;usedRaster=stationaryRaster;
        }
      }
    }

    function paintMovingViewport(){
      // Clearing a query often jumps straight back to an exact, cached overview.
      if(whole)return;
      if(!content&&(large||movingFiles||cacheView)&&moving&&canDamage&&!scenePatch.size&&resize?.kind!=="text"&&!editor.preview){
        // One high-resolution document can cost more to repaint than many simple shapes.
        // Bound the temporary moving surface on high-DPI displays. The settled frame uses full resolution.
        const movingRatio=movingFiles?Math.min(ratio,Math.sqrt(4_800_000/(width*height))):ratio;
        const clean=old.clean&&(camera.zoom>old.camera.zoom||panning)?{canvas,camera:old.camera,ratio}:undefined;
        content=panning?cameraRaster.pan(camera,width,height,ratio,activeTheme,rasterGroups,cachedBitmap,clean):
          cameraRaster.paint(camera,width,height,movingRatio,activeTheme,rasterGroups,cachedBitmap,animatingZoom,clean);
        if(content){
          if(!sameZoom)lastZoomRaster=traceStart;
          lastCameraUse=traceStart;
          cameraTrim??=setTimeout(trimCameraLevels,trimDelay);
        }
      }
    }

    function findDragDamage(){
      if(!content&&dragSurface&&stable&&(large||measured||wide&&old.costlyView)&&!cameraChanged&&old.canDamage&&
        old.selection===editor.selectedIds&&editor.draggingObjects&&editor.preview&&sameDragSelection(old.drawnSelection,selected)){
        damage=dragDamage(projector,old.patch,scenePatch,camera,width,height,ratio,activeTheme,old.guides,guides);
        if(damage)for(const image of old.assets)paintedImages.add(image);
      }
    }

    function restoreImageReferences(){
      if(imageRepair){
        damage=imageRepair;
        // Keep every visible reference so the single decoder can advance even
        // when the next missing asset is outside this particular repair.
        missing=old!.missing;
        for(const id of old!.assets)paintedImages.add(id);
      }
    }

    function limitAnimationDamage(){
      if(partialAnimation){
        const a=worldToScreen(frameDamage.min,camera),b=worldToScreen(frameDamage.max,camera);
        damage={min:{x:Math.max(0,Math.floor(a.x)-2),y:Math.max(0,Math.floor(a.y)-2)},
          max:{x:Math.min(width,Math.ceil(b.x)+2),y:Math.min(height,Math.ceil(b.y)+2)}};
      }
    }

    function projectFrame(){
      const include=resize?.kind==="group"?[]:selected;
      const visible=damage?projector.query({
        min:screenToWorld({x:damage.min.x-32,y:damage.min.y-32},camera),
        max:screenToWorld({x:damage.max.x+32,y:damage.max.y+32},camera)
      },scenePatch,include):selectionCamera&&layer?layer.groups:content?include.flatMap(id=>projector.group(id,scenePatch)??[]):visibleScene(include,downstream.patch);
      const groups=motion.active?motion.drawList(visible,id=>projector.paintOrder(id)):visible;
      const displayed=timers?.paint(groups)??groups;
      return {visible,displayed};
    }

    function placeTimers(){
      timers?.place(camera,!editor.busy&&!space&&!flow.mode&&!inkArmed&&!textOverlay.active&&!textArmed&&!mind.armed&&!paths.mode&&editor.tool==="select");
    }

    function placeWebPages(){
      if(!partialAnimation){
        // During a cached pan the ordered projection stays fixed. Drag, erase
        // and other previews still need the live, filtered scene for occlusion.
        const cachedWeb=webPages.mounted&&content&&simpleContent&&!scenePatch.size&&!editor.preview;
        const groups=cachedWeb?projector.all():webPages.mounted&&(content||damage)?visibleScene(selected):displayed;
        webPages.place(groups,camera,width,height,
          !editor.busy&&!flow.mode&&!inkArmed&&!textOverlay.active&&!textArmed&&!mind.armed&&editor.tool!=="hand",
          cachedWeb?selected:undefined);
      }
    }

    function settleViewport(){
      // Defer opening readers until motion stops, including a pan from a blank area.
      if(moving&&!content&&!movingFiles)movingFiles=filesOnCanvas.hasVisible(visible,fileView,camera.zoom*ratio);
      const zooming=moving&&zoomMotion.active&&!content&&simpleContent&&!scenePatch.size;
      if(scaledPreview||moving&&(content||movingFiles||zooming)){
        clearTimeout(cameraSettle);
        cameraSettle=setTimeout(()=>{
          cameraSettle=undefined;sharpenNext=true;repaintMain=true;requestDisplay();
        },large&&!movingFiles&&!whole?60:120);
      }else if(!partialAnimation){
        if(cameraSettle!==undefined){clearTimeout(cameraSettle);cameraSettle=undefined;}
        if(movingFiles){cameraRaster.clear();movingFiles=false;}
      }
      if(!firstFrame&&!moving&&!content&&!damage&&!viewportPaused)filesOnCanvas.sync(visible,editor.doc,vault,camera.zoom*ratio,fileView);
      return zooming;
    }

    function canSnapshotOverview(){
      return !scaledPreview&&!objects&&large&&!firstFrame&&!content&&!damage&&!moving&&canDamage&&
        !editor.preview&&!scenePatch.size&&!vault.hasAnimations&&!filesOnCanvas.hasFrames&&
        typeof OffscreenCanvas!=="undefined"&&Math.ceil(width*ratio)*Math.ceil(height*ratio)<=10_000_000&&
        displayed.length===editor.doc.order.length&&displayed.every(({id,bounds:{min,max}})=>{
          const item=editor.doc.objects[id];
          return (item.kind==="image"||item.kind==="attachment"||item.kind==="ink"||
            item.kind==="timer"&&!timers?.running(item.id)||item.kind==="shape"&&!item.content&&item.fill!=="transparent")&&
            min.x*camera.zoom+camera.offset.x>=16&&min.y*camera.zoom+camera.offset.y>=16&&
            max.x*camera.zoom+camera.offset.x<=width-16&&max.y*camera.zoom+camera.offset.y<=height-16;
        });
    }

    function paintOverview(){
      const job=sharpObjects(displayed,camera,width,height,ratio,activeTheme,sampleBitmap,editor.doc.theme,cameraRaster.cards);
      if(!job.step(sharpen&&old?performance.now()+5:Infinity)&&old){
        // Keep the last complete preview on screen until every pen sample
        // has been redrawn. New input supersedes this pass immediately.
        const finish=()=>{
          if(lifetime.signal.aborted||viewportPaused||priorPaint!==old||repaintMain||editor.camera!==camera){
            job.canvas.width=0;return;
          }
          if(!job.step(performance.now()+5)){requestAnimationFrame(finish);return;}
          old.snapshot={pixels:job.canvas,camera,assets:paintedImages};
          sharpenNext=true;repaintMain=true;requestDisplay();
        };
        requestAnimationFrame(finish);
        return false;
      }
      objects=job.canvas;
      return true;
    }

    function frameAppearance(){
      const calendar=dayEditor.active&&editor.selection&&!editor.busy?editor.doc.objects[editor.selection]:undefined;
      const selectedDay=calendar?.kind==="calendar"?dayEditor.selectedDay(calendar):undefined;
      // The editor uses real form elements. Keep the original geometry for selection, exports and snapshots.
      const drag=nodeTap?.tier;
      const painted=nativeFaces.size||todoFaces.size||drag?.point?displayed.map((group:DrawGroup)=>
        drag?.point&&drag.card.id===group.id&&editor.doc.objects[group.id]===drag.card?tierPreview(group,drag):
        nativeFaces.has(group.id)||todoFaces.has(group.id)?{...group,items:[]}:group):displayed;
      const scope=editor.editingGroup,fade=scope?groupPreferences.value.outsideOpacity/100:1;
      const isolation=scope?{
        bounds:projector.selectedBounds(groupUnit(editor.doc,scope),scenePatch),
        opacity:(id:Id)=>editor.isInEditingScope(id)?1:fade,
      }:undefined;
      return {calendar,selectedDay,painted,isolation};
    }

    function paintCanvas(){
      return view.draw(painted,camera,downstream.scope??outlined,editor.marquee,sampleBitmap,editing,passive?undefined:flowDecor,
        mindDecor,resize,ink.preview,paths.decor(),guides,motion.active?motion.paint:undefined,{isolation,content,objects,zooming,damage,selectionCamera,summary:summaryDecor,
          measurements:guides?.some(g=>g.kind!=="alignment")?measurementSpace():undefined,
          calendarCell:boardFind?.active?undefined:nodeTap?.note?.target?calendarCell(nodeTap.note.item,nodeTap.note.target):
            calendar?.kind==="calendar"&&selectedDay?calendarCell(calendar,selectedDay):ganttSelection.current?.box,
          outlineGroup:!resize&&!downstream.scope&&editor.doc.flowGroups?id=>editor.outlineGroup(id):undefined});
    }

    function cleanViewport(){
        return !scaledPreview&&(large||costlyView||motionCost.active(traceStart))&&canDamage&&!content&&
          (!damage||!!imageRepair&&!!old?.restoreClean)&&!scenePatch.size&&!editor.preview&&!resize&&!selected.length&&
          !mindDecor?.selected&&!ink.preview&&!vault.hasAnimations&&!filesOnCanvas.hasFrames&&!visible.some(group=>group.section);
    }

    function rememberFrame(){
      priorPaint={camera,doc:editor.doc,patch:scenePatch,visibility:editor.visibilityRevision,selection:editor.selectedIds,costlyView,drawnSelection:selected,guides,
        missing:!content&&!objects&&(!damage||imageRepair)?missing:undefined,
        topics:editor.selectedTopics,selectionFrame:editor.marquee||editor.preview||downstream.scope?undefined:frame,
        snapshot:objects?{pixels:objects,camera,assets:paintedImages}:moving||editor.preview||boardFind?.active?snapshot:whole,
        width,height,ratio,theme:activeTheme,assets:paintedImages,canDamage:!scaledPreview&&dragSurface&&!content&&!(resize?.kind==="group"&&resize.rotation),
        clean:cleanViewport()};
    }

    function warmMotionCache(){
      if(wide&&(costlyView||large&&priorPaint!.clean)&&canDamage&&!moving&&!content&&(!damage||imageRepair)&&
        !editor.busy&&!scenePatch.size&&!vault.hasAnimations&&!filesOnCanvas.hasFrames)
        prepareMotionPreviews(large&&view.paintedCardCharacters<512);
    }

    function updateImageCache(){
      // A hidden WebView may not run rAF. Visibility changes also request a fresh paint.
      if(firstFrame){
        if(paintedImages.size||visible.some(group=>group.filePreview))invalidate();
      }else if(!content&&(!damage||imageRepair))imageCache.updateVisible(paintedImages,vault,wide&&costlyView&&!moving?4:1);
      else if(content&&moving)imageCache.cancelPending();
    }

    function placeAnimatedImages(){
      if(!firstFrame&&vault.hasAnimations){
        animations.place(content||damage?visibleScene([]):visible,camera,width,height,vault,imageCache,
          windowFocused&&!viewportPaused&&!outlineEditor.active&&!viewport.inert,
          canvasCodeCopiesActive()?point=>hitDetail(inScope(projector.query({min:point,max:point},scenePatch)),point,0,camera.zoom)?.group.id:undefined);
      }
      if(holdingExitImages&&!motion.active){imageCache.retain(new Set(Object.keys(editor.doc.assets)));holdingExitImages=false;}
    }

    function placePointerOverlays(){
      const outline=pointerOutline();
      // At a snap target the port or its suggested connection already marks the start.
      const portFeedback=flow.mode==="connect"&&!flow.freeDrawing&&(!!outline||!!flowDecor?.markers.some(mark=>mark.active));
      paintPlacement(portFeedback);
      pointerFeedback.draw(outline,passive?flowDecor:undefined,editor.camera,activeTheme,width,height,ratio,nodeFeedback());
      hoveringConnection=Boolean(flowDecor?.draft&&flowDecor.arrow);
      placeOverlay(hoveringConnection);
      boardFind?.draw(width,height);
      if(!content&&canvasCodeCopiesActive())canvasCodeCopies.place(inScope(displayed),camera,width,height,activeTheme,
        region=>projector.query(region,scenePatch));
      else canvasCodeCopies.clear();
      const calc=selected.length===1&&canvasCodeCopiesActive()&&!editor.selectionLocked&&!editor.groupAt(selected[0])?
        editor.doc.objects[selected[0]]:undefined;
      calculatorSelection.place(isCard(calc)&&calc.content.kind==="calculator"?calc:undefined,camera);
    }

    function placeFrameActions(){
      let actionFrame=frame;
      if(!frame&&showSelectionActions&&selected.length===1){
        const bounds=projector.group(selected[0],scenePatch)?.bounds;
        if(bounds){
          const min=worldToScreen(bounds.min,camera);
          // Leave space for the rotation handle on a single editable member.
          actionFrame={min:editor.selectionLocked?min:{...min,y:min.y-34},max:worldToScreen(bounds.max,camera)};
        }
      }
      if(actionFrame&&!downstream.scope&&!textOverlay.active&&!inkArmed){
        const count=marquee?.count??(editor.preview?outlined.length+(mindDecor?.range?.length??0):editor.selectedElementCount);
        const rect=viewport.getBoundingClientRect();
        placeSelectionCount(selectionBadge,actionFrame,count,overlayViewport(rect),rect,[...selectionObstacles,openHeaderPopover()],
          showSelectionActions&&!marquee&&!editor.preview?selectionActions:undefined,
          resize?.kind==="group"?rotationHandle(resize,camera).knob:undefined);
      }else selectionBadge.hidden=selectionActions.hidden=true;
    }

    function recordFrameTrace(){
      const frameDetail=debug?.trace.record(timestamp,frameRequest,{start:traceStart,scene:traceScene,cache:traceCache,query:traceQuery,canvas:traceCanvas,end:performance.now()},
        {phase:cameraChanged?(old&&old.camera.zoom!==camera.zoom?"zoom":"pan"):editor.draggingObjects?"drag":sharpen?"settle":"edit",
          paint:content?"bitmap":damage?"damage":"full",cache:content?usedRaster.work:"none",zoom:camera.zoom,
          canvasGroups:displayed.length,cacheGroups:content?usedRaster.queriedGroups+extraRasterGroups:0,selected:selected.length},debug.pace.expectedGap());
      debug?.meter.rendered(timestamp,frameRequest,debug.pace.expectedGap(),frameDetail);
    }

    function scheduleNextFrame(){
      if(!content&&!damage&&simpleContent&&!scenePatch.size&&selected===editor.selectedIds&&
        !editor.editingGroup&&!editor.busy&&!moving&&!vault.hasAnimations&&!ranges.size&&!editor.selectionLocked)prepareSelectedLayer(selected);
      if(motion.active||motion.topics.animatingHint||avoidance?.animating)invalidate();
    }
}
let componentDrawer:HTMLElement|undefined;
function practiceGutter(){
  // The practice card floats over the canvas on wide screens. The first fit
  // precedes its React mount, so read its reserved width from the workspace.
  return practice?.visible&&!zen?parseFloat(getComputedStyle(workspaceRoot).getPropertyValue("--practice-gutter"))||0:0;
}
function canvasSafeInsets(rect:DOMRect):CanvasInsets|undefined{
  const guide=practiceGutter();
  if(panelUI){
    const {left,right}=panelUI.insets(rect.width);
    return guide||left||right?{left:Math.max(guide,left),right,top:0,bottom:0}:undefined;
  }
  const safe=phoneSafeArea?.getClientRects()[0];
  const dock=rect.width>=720?componentDrawer?.getClientRects()[0]:undefined;
  if(!safe&&!dock&&!guide)return;
  return {
    left:Math.max(guide,(safe?.left??rect.left)-rect.left,dock?dock.right-rect.left+12:0),
    right:safe?Math.max(0,rect.right-safe.right):0,
    top:safe?Math.max(0,safe.top-rect.top):0,bottom:safe?Math.max(0,rect.bottom-safe.bottom):0,
  };
}
// Keep a fitted board in view without losing the user's zoomed-in workspace.
// Closing restores the original view only if the user hasn't moved since.
function reserveDrawer(drawer:HTMLElement,signal:AbortSignal){
  componentDrawer=drawer;panelUI?.drawer(drawer);
  const before=editor.camera,generation=editor.generation;
  let fitted:Camera|undefined;
  signal.addEventListener("abort",()=>{
    if(componentDrawer!==drawer)return;
    componentDrawer=undefined;panelUI?.drawer();
    if(fitted&&editor.camera===fitted&&editor.generation===generation&&!editor.busy&&!lifetime.signal.aborted)
      editor.setCamera(before);
  },{once:true});
  if(width<720||editor.busy||!editor.doc.order.length)return;
  updateScene();
  const groups=projector.all(scenePatch),bounds=groupBounds(groups);
  if(!bounds)return;
  const start=worldToScreen(bounds.min,before),end=worldToScreen(bounds.max,before);
  const area=canvasViewport(),left=area.safeInsets?.left??0;
  const right=area.usableWidth??width;
  if((start.x>=left&&end.x<=right)||start.x<0||start.y<0||end.x>width||end.y>height||right-left<310)return;
  zoomMotion.cancel();
  const target=fitCanvas(groups,area);
  if(target.zoom>before.zoom)editor.pan({x:start.x<left?left-start.x+8:right-end.x-8,y:0});
  else editor.setCamera(target);
  fitted=editor.camera;
}
function overlayViewport(rect:DOMRect):ScreenArea{
  const visual=window.visualViewport;
  const x=visual?visual.offsetLeft-rect.left:0, y=visual?visual.offsetTop-rect.top:0;
  const insets=canvasSafeInsets(rect);
  return {
    left:Math.max(insets?.left??0,x),top:Math.max(insets?.top??0,y),
    right:Math.min(width-(insets?.right??0),unobstructedWidth(),x+(visual?.width??width)),
    bottom:Math.min(height-(insets?.bottom??0),y+(visual?.height??height)),
  };
}
function openHeaderPopover(){
  return root.querySelector<HTMLElement>(".header-disclosure[open] > .header-popover");
}
function placeOverlay(previewingConnection=false){
  chartEditor.place();
  placePictureGrips();
  const selected=editor.selectedIds.length===1?editor.doc.objects[editor.selection??""]:undefined;
  const mark=selected?.kind==="mindmap"?{id:selected.id,key:focusedMapTopic(selected)?.topicId??selected.rootId}:
    selected?.kind==="shape"&&!selected.content&&!selected.assetId&&!selected.interaction?{id:selected.id,key:flowKey}:undefined;
  taskLinks.position(editor.doc.schemaVersion>=11?mark:undefined,editor.tool!=="select"||!!flow.mode||inkArmed||textArmed||
    !!paths.mode||textOverlay.active||chartEditor.active||!!mindDraft||!!editor.preview||!!mind.pointer||space);
  placeFormattingOverlay(previewingConnection);
  placeTopicQuickAdds();
  placeNoteEditor();
  if(practiceTarget){
    const row=ui.onboarding.read()==="select"&&!outlineEditor.active&&practiceParentRow();
    practiceTarget.hidden=!row;
    if(row){
      const {min,max}=boxBounds(row.box),a=worldToScreen(min,editor.camera),b=worldToScreen(max,editor.camera);
      Object.assign(practiceTarget.style,{left:(a.x-4)+"px",top:(a.y-4)+"px",width:(b.x-a.x+8)+"px",height:(b.y-a.y+8)+"px"});
    }
  }
}
function practiceParentRow(){
  const map=getMap(editor,practiceParent.mapId);
  return map&&!editor.isHidden(map.id)?topicBox(map,practiceParent.topicId):undefined;
}
function centerPracticeParent(){
  const row=practiceParentRow();
  if(!row)return;
  const {at,width:topicWidth,height:topicHeight}=row.box;
  const {left=0,right=0}=canvasSafeInsets(viewport.getBoundingClientRect())??{};
  editor.setCamera({zoom:1,offset:{x:(width+left-right-topicWidth)/2-at.x,y:(height-topicHeight)/2-at.y}});
}
let noteOrigin:ReturnType<ElementNoteBubbles["editOrigin"]>;
function placeNoteEditor(){
  const view=activeNote();
  if(!view||noteEditor.hidden)return;
  const {objectId,topicId}=view.entry.ref;
  const rect=viewport.getBoundingClientRect(),available=overlayViewport(rect);
  let anchor:ScreenArea|undefined,top=available.top,bottom=available.bottom;
  if(outlineEditor.active){
    const row=outlineEditor.root.querySelector<HTMLElement>('[data-outline-topic="'+CSS.escape(topicId??"")+'"]')?.getBoundingClientRect();
    if(row)anchor={left:row.left-rect.left,top:row.top-rect.top,right:row.right-rect.left,bottom:row.bottom-rect.top};
    const scroll=outlineEditor.root.querySelector(".mind-outline-scroll")?.getBoundingClientRect();
    if(scroll)top=Math.max(top,scroll.top-rect.top);
  }else{
    const item=editor.doc.objects[objectId],group=projector.group(objectId,scenePatch);
    if(item&&group&&!editor.isHidden(objectId))anchor=noteAnchor(group,editor.camera,item.kind,topicId);
    for(const control of canvasViewport().occlusions??[]){
      if(control.edge==="top")top=Math.max(top,control.bottom);
      else bottom=Math.min(bottom,control.top);
    }
  }
  if(bottom-top<170){top=available.top;bottom=available.bottom;}
  const frame={left:available.left+10,right:available.right-10,top:top+10,bottom:bottom-10};
  noteEditor.style.maxWidth=Math.max(0,frame.right-frame.left)+"px";
  noteEditor.style.maxHeight=Math.max(0,frame.bottom-frame.top)+"px";
  const spot=noteEditorPosition(anchor,frame,noteEditor.offsetWidth,noteEditor.offsetHeight,area=>{
    if(outlineEditor.active)return false;
    const region={min:screenToWorld({x:area.left-4,y:area.top-4},editor.camera),
      max:screenToWorld({x:area.right+4,y:area.bottom+4},editor.camera)};
    return marqueeHit(projector.query(region,scenePatch),region,new Map()).length>0;
  },noteOrigin);
  noteEditor.style.transform="translate("+spot.left+"px,"+spot.top+"px)";
  if(spot.tail)noteEditor.dataset.tail=spot.tail;else delete noteEditor.dataset.tail;
}
const noteSize=new ResizeObserver(()=>{if(activeNote()){placeNoteEditor();invalidate();}});
noteSize.observe(noteEditor);
cleanups.push(()=>noteSize.disconnect());
listen(outlineEditor.root,"scroll",placeNoteEditor,true);
function placeCanvasNotes(groups?:readonly DrawGroup[]){
  if(reopening||outlineEditor.active||textOverlay.active||lockControlsBusy()||inkArmed||textArmed||paths.mode||
    mind.armed||flow.mode||flow.working||space||editor.tool!=="select"||!elementNoteBubbles.hasNotes(editor.doc)){
    elementNoteBubbles.clear();return;
  }
  const rect=viewport.getBoundingClientRect(),camera=editor.camera,topics=new Map<Id,Set<Id>>();
  const occupied=[...topControls,...bottomControls,...selectionObstacles,...Object.values(quickAddButtons),
    outlineEditor.root,mindPanel,selectionBadge,selectionActions,noteEditor,openHeaderPopover()].flatMap(control=>{
    if(!control?.getClientRects().length)return [];
    const box=control.getBoundingClientRect();
    return [{left:box.left-rect.left,top:box.top-rect.top,right:box.right-rect.left,bottom:box.bottom-rect.top}];
  });
  const worldArea=(area:ScreenArea,pad:number)=>({min:screenToWorld({x:area.left-pad,y:area.top-pad},camera),
    max:screenToWorld({x:area.right+pad,y:area.bottom+pad},camera)});
  elementNoteBubbles.place(editor.doc,inScope(groups??visibleScene([])),camera,overlayViewport(rect),occupied,selectedNoteRef(),(area,leader)=>{
    const region=worldArea(area,2);
    topics.clear();
    const nearby=projector.query(region,scenePatch);
    if(marqueeHit(nearby,region,topics).length>0||nearby.some(group=>noteOverlapsMindBranches(group,region)))return true;
    const leaderRegion=worldArea(leader,1);
    return projector.query(leaderRegion,scenePatch).some(group=>noteOverlapsMindBranches(group,leaderRegion,true));
  },activeNote()?.entry.ref);
}
function quickTopicSelection():TopicRef|undefined{
  if(multiSelect||lockControlsBusy()||textOverlay.active||activeNote()||outlineEditor.active||!arrangeMenu.hidden||editor.tool!=="select"||
    editor.selectionLocked||space||textArmed||inkArmed||paths.mode||mind.armed||flow.mode||flow.working||downstream.scope)return;
  const ref=singleTopicSelection();
  if(ref&&!editor.isHidden(ref.mapId)&&(editor.selectedTopics.get(ref.mapId)?.size??0)<=1)return ref;
}
function placeTopicQuickAdds(){
  const ref=picturePreview?undefined:quickTopicSelection(),map=ref&&getMap(editor,ref.mapId);
  const row=map&&ref&&topicBox(mind.displayMap(map),ref.topicId,motion.topics.liveRows(map.id));
  let areas:ReturnType<typeof topicQuickAddAreas>={};
  if(map&&row){
    const rect=viewport.getBoundingClientRect(),camera=editor.camera;
    const controls=[...topControls,...bottomControls,...selectionObstacles,mindPanel,openHeaderPopover()];
    const occupied=controls.flatMap(control=>{
      const box=control?.getBoundingClientRect();
      return box?.width&&box.height?[{left:box.left-rect.left,top:box.top-rect.top,right:box.right-rect.left,bottom:box.bottom-rect.top}]:[];
    });
    const bounds=boxBounds(row.box),a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera);
    areas=topicQuickAddAreas(topicStructureView(map,row.topic.id),row,
      {left:a.x,top:a.y,right:b.x,bottom:b.y},overlayViewport(rect),row.topic.id!==map.rootId,area=>{
        if(occupied.some(box=>overlapsArea(area,box)))return true;
        const region={min:screenToWorld({x:area.left,y:area.top},camera),max:screenToWorld({x:area.right,y:area.bottom},camera)};
        return marqueeHit(projector.query(region,scenePatch),region,new Map()).length>0;
      },row.parent?topicStructureView(map,row.parent):undefined);
    const labels={top:tr("在上方添加同级主题"),bottom:tr("在下方添加同级主题"),
      left:tr("在左侧添加同级主题"),right:tr("在右侧添加同级主题")};
    function label(id:string,title:string){ui.patch(id,{title,"aria-label":title});}
    const undated=areas.orderLabel==="undated";
    if(areas.beforeEdge)label("topic-quick-sibling-before",undated?tr("在大纲前面添加同级主题（未排期）"):
      areas.orderLabel?tr("在前面添加同级主题"):labels[areas.beforeEdge]);
    if(areas.afterEdge)label("topic-quick-sibling",undated?tr("在大纲后面添加同级主题（未排期）"):
      areas.orderLabel?tr("在后面添加同级主题"):labels[areas.afterEdge]);
    label("topic-quick-child",areas.directed?tr("在右侧添加子主题"):tr("添加子主题"));
  }
  quickAddTarget=ref&&quickAddRelations.some(relation=>areas[relation])?{...ref,directed:areas.directed}:undefined;
  quickAddGroup.hidden=!quickAddTarget;
  for(const relation of quickAddRelations)placeTopicQuickAdd(quickAddButtons[relation],areas[relation]);
}
function placeFormattingOverlay(previewingConnection=false){
  if(hideDuringGesture())return;
  if(formatBar.inspectorOpen)inspectorDraft?.syncDraft?.(textFormatDraft??textOverlay.card?.item);
  const external=formatBar.activeTarget();
  const contextProperties=contextPropertiesSelection();
  formatBar.propertiesEnabled=!textOverlay.active&&(lite()||desktop||!contextProperties);
  if(!external&&!textOverlay.active&&(!editor.selectedIds.length||editor.selectionLocked)){formatBar.hide();return;}
  const rect=viewport.getBoundingClientRect(),available=overlayViewport(rect);
  const dockTop=Math.min(...Array.from(bottomControls,el=>!el.getClientRects().length
    ?height:el.getBoundingClientRect().top-rect.top));
  const barSpace={...available,bottom:Math.min(available.bottom,dockTop-6)};
  const touch=touchLayout.matches;
  positionEditor();
  if(placeActiveTarget())return;
  const id=editor.selection;
  const selected=id?(editor.preview?.objects.get(id)??motion.objects.get(id)??editor.doc.objects[id]):undefined;
  if(placeSelectionContext())return;
  if(placeObjectTools())return;
  const item=currentTextItem();
  if(!item||editor.isLocked(item.id)||editor.isHidden(item.id)||reopening||(!textOverlay.active&&(editor.tool!=="select"||textArmed||inkArmed||mind.armed||mind.active||paths.mode||flow.working))){formatBar.hide();return;}
  placeTextTools(item);

  function hideDuringGesture():boolean{
    if(multiSelect&&!textOverlay.active){tables.hide();formatBar.hide();return true;}
    if(outlineEditor.active||activeNote()||selectionToolsPaused||componentOwned&&!textOverlay.active){formatBar.hide();return true;}
    if(previewingConnection||editor.marquee||mind.pointer?.moving||editor.draggingObjects&&translationCandidates?.layer){formatBar.hide();return true;}
    return false;
  }

  function positionEditor(){
    // Keep the editor clear of the dock and leave room for the floating formatting bar.
    const card=textOverlay.card?.item;
    let editArea=(touch||card)&&barSpace.bottom>available.top+100?barSpace:available;
    const typingNode=textOverlay.nodeBox;
    if(zen||android&&typingNode)editArea=available;
    else if(desktop&&textOverlay.active&&(typingNode||textOverlay.card||textFormatDraft||tables.editing)){
      // The toolbar can wrap onto a second row. Measure the actual controls, including the editing hint.
      const top=Math.max(available.top,...[formatBar.root,...topControls,required("flow-help")]
        .map(el=>el.getClientRects().length?el.getBoundingClientRect().bottom-rect.top+6:0));
      const bottom=barSpace.bottom;
      if(bottom>top+48)editArea={...barSpace,top,bottom};
    }else if(card){
      // Floating phone menus and zoom occupy the first row. If the format bar
      // cannot fit below them it moves over the last line and the source switch.
      const space=(formatBar.root.offsetHeight||(touch?54:38))+18;
      const top=Math.max(editArea.top,...Array.from(topControls,el=>el.getBoundingClientRect().bottom-rect.top));
      if(editArea.bottom-top>=space+48){
        editArea=panel&&compactPanels?.matches?{...editArea,top,bottom:editArea.bottom-space}:{...editArea,top:top+space};
      }
    }
    // When the keyboard shortens the viewport, move the label and its node together.
    const delta=typingNode?editBoxPan(typingNode,editor.camera,editArea,12):card&&cardEditPan(card,editor.camera,editArea);
    if(delta)editor.pan(delta);
    if(textOverlay.active)textOverlay.place(editor.camera,editArea,activeTheme,card?view.labelBackdrop(card.id):undefined,touch,view.editorColors);
    formatBar.docked=Boolean(panel&&compactPanels?.matches);
    formatBar.sheet=compactProperties.matches;
    formatBar.occupied=[...topControls,openHeaderPopover(),outlineEditor.root].flatMap(control=>{
      if(!control?.getClientRects().length)return [];
      const bounds=control.getBoundingClientRect();
      return [{left:bounds.left-rect.left,right:bounds.right-rect.left,top:bounds.top-rect.top,bottom:bounds.bottom-rect.top}];
    });
  }

  function placeActiveTarget():boolean{
    if(external){
      const frame=textOverlay.card?.frame.getBoundingClientRect();
      const anchor=frame?{left:frame.left-rect.left,top:frame.top-rect.top,right:frame.right-rect.left,bottom:frame.bottom-rect.top}:external.anchor;
      formatBar.show(external.target,anchor,barSpace);return true;
    }
    if(mindDockSelection()&&!textOverlay.active){
      formatBar.showMindDock(barSpace);return true;
    }
    return false;
  }

  function placeSelectionContext():boolean{
    const singleText=editor.selectedIds.length===1&&selected&&selected.kind==="text";
    if(!lite()&&!textOverlay.active&&contextProperties&&!singleText){
      if(reopening||!wholePathMode()||editor.busy)formatBar.hide();
      else if(desktop&&formatBar.hasTools&&!(selected?.kind==="image"&&formatBar.inspectorOpen))formatBar.showObject(barSpace,barSpace);
      else formatBar.showContext(barSpace);
      return true;
    }
    return false;
  }

  function placeObjectTools():boolean{
    if(!textOverlay.active&&!reopening&&!textArmed&&!inkArmed&&!flow.working&&!editor.draggingCopies&&
      (editor.selectedIds.length>1||selected&&selected.kind!=="text"&&(lite()||selected.kind!=="shape"||isGantt(selected)))){
      const camera=editor.camera,topic=selected&&selected.kind==="mindmap"&&focusedMapTopic(selected);
      const bounds=objectBounds();
      function objectBounds(){
        const row=topic&&selected&&selected.kind==="mindmap"?topicBox(mind.displayMap(selected),topic.topicId,motion.topics.liveRows(selected.id)):undefined;
        let bounds=row&&boxBounds(row.box);
        if(!bounds&&editor.selectedTopics.size){
          for(const id of editor.selectedIds){
            const range=editor.selectedTopics.get(id),map=range&&getMap(editor,id);
            if(map){
              const shown=mind.displayMap(map),rows=motion.topics.liveRows(id);
              for(const topicId of range){const topic=topicBox(shown,topicId,rows);if(topic)bounds=mergeBounds(bounds,boxBounds(topic.box));}
            }else{
              const group=projector.group(id,displayPatch());if(group)bounds=mergeBounds(bounds,group.bounds);
            }
          }
        }
        bounds??=projector.selectedBounds(editor.selectedIds,displayPatch());
        return bounds;
      }
      if(bounds&&formatBar.hasTools){
        const a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera);
        const box=selectionBox(),handles=box&&box.kind!=="table"&&box.kind!=="calendar"&&box.kind!=="timer"&&box.kind!=="gantt"&&box.kind!=="section"?[rotationHandle(box,camera).knob]:[];
        const mapGroup=topic&&projector.group(topic.mapId,displayPatch());
        const overlapsTopic=mapGroup?(area:ScreenArea)=>marqueeHit([mapGroup],{
          min:screenToWorld({x:area.left,y:area.top},camera),max:screenToWorld({x:area.right,y:area.bottom},camera),
        },new Map()).length>0:undefined;
        formatBar.showObject({left:a.x,top:Math.min(a.y,...handles.map(h=>h.y-5)),right:b.x,bottom:b.y},barSpace,handles,overlapsTopic);return true;
      }
    }
    return false;
  }

  function placeTextTools(item:TextObject){
    const field=textOverlay.field;
    let anchor:ScreenArea;
    if(field){
      const box=field.getBoundingClientRect();
      anchor={left:box.left-rect.left,top:box.top-rect.top,right:box.left-rect.left+box.width,bottom:box.top-rect.top+box.height};
    }else{
      const box=boxBounds(textFrame(item)),a=worldToScreen(box.min,editor.camera),b=worldToScreen(box.max,editor.camera);
      anchor={left:a.x,top:a.y,right:b.x,bottom:b.y};
    }
    const generation=editor.generation;
    const apply=(change:FormatChange,gesture?:FormatGesture)=>{
      if(editor.generation!==generation||editor.isLocked(item.id)||editor.isHidden(item.id)||reopening)return;
      const original=editor.doc.objects[item.id];
      const draft=textFormatDraft??(original?.kind==="text"?original:item);
      const values={fontSize:draft.fontSize,color:draft.color,align:draft.align,width:draft.width,...change};
      if(textFormatDraft?.id===item.id){
        const next=planTextStyle(draft,values);
        if(next&&next!==draft){textFormatDraft=next;textOverlay.restyle(next);}
      }else if(!textOverlay.active&&editor.selection===item.id&&original===draft){inspectorDraft?.reset();setTextStyle(editor,draft,values,formatSeries(gesture,editor.history));}
    };
    // Reserve the bottom dock and visible overlay panel when placing the toolbar.
    formatBar.show({id:item.id,layout:"text",capabilities:standaloneCapabilities,values:{color:standaloneInk(item,activeTheme),autoInk:automaticTextColor(item),
      background:item.background,fontFamily:item.fontFamily??"system",fontSize:item.fontSize,fontWeight:item.fontWeight??500,italic:Boolean(item.italic),align:item.align},
      get composing(){return textOverlay.inComposition;},apply,focus:()=>{const target=textOverlay.field??canvas;if(document.activeElement!==target)target.focus({preventScroll:true});}
    },anchor,barSpace);
  }

  function currentTextItem(){
    return textFormatDraft??(!textOverlay.active&&selected&&selected.kind==="text"?selected:undefined);
  }
}
listen(window.visualViewport,"resize",()=>placeOverlay());
listen(window.visualViewport,"scroll",()=>placeOverlay());
function unobstructedLeft(canvasWidth=width){return Math.max(practiceGutter(),panelUI?.insets(canvasWidth).left??0);}
function unobstructedCenter(canvasWidth=width){return (unobstructedLeft(canvasWidth)+unobstructedWidth(canvasWidth))/2;}
function unobstructedWidth(canvasWidth=width){
  if(panelUI)return canvasWidth-panelUI.insets(canvasWidth).right;
  const overlay=componentOwned&&componentInspector?.visible()&&!selectionToolsPaused?componentInspector.root:
    !mindPanel.hidden&&!compactMindPanel.matches?mindPanel:panel&&!compactPanels?.matches?required(panel+"-panel"):undefined;
  if(!overlay)return canvasWidth;
  const edge=overlay.getBoundingClientRect().left-viewport.getBoundingClientRect().left;
  return edge>canvasWidth/2&&edge<canvasWidth?edge:canvasWidth;
}
function measurementSpace(){
  const {safeInsets,usableWidth,occlusions}=canvasViewport();
  const controls=[...occlusions??[]],origin=viewport.getBoundingClientRect();
  for(const element of [inspector,required("flow-help")]){
    const r=element.getClientRects()[0];
    if(r)controls.push({id:element.id,edge:"top",left:r.left-origin.left,right:r.right-origin.left,
      top:r.top-origin.top,bottom:r.bottom-origin.top});
  }
  return {left:safeInsets?.left??0,right:Math.min(usableWidth??width,width-(safeInsets?.right??0)),
    top:safeInsets?.top??0,bottom:height-(safeInsets?.bottom??0),occlusions:controls,
    widthLabel:chromeText.matchedWidth,heightLabel:chromeText.matchedHeight};
}
function canvasViewport(revealCanvas=false):CanvasViewport{
  if(portable&&root.inert){
    const w=viewport.clientWidth,h=viewport.clientHeight;
    return {width:w,height:h,occlusions:[{id:"host",edge:"top",left:w-108,right:w,top:0,bottom:50}]};
  }
  // The compact layer sheet can cover almost the entire board.
  if(!zen&&revealCanvas&&compactPanels?.matches)dismissCanvasPanel();
  const w=viewport.clientWidth,h=viewport.clientHeight,rect=viewport.getBoundingClientRect();
  const usableWidth=unobstructedWidth(w),occlusions:CanvasControl[]=[];
  function measure(elements:Iterable<HTMLElement>,edge:CanvasControl["edge"]){
    for(const el of elements){
      if(!el.getClientRects().length)continue;
      const r=el.getBoundingClientRect(),left=Math.max(0,r.left-rect.left),right=Math.min(usableWidth,r.right-rect.left);
      const top=Math.max(0,r.top-rect.top),bottom=Math.min(h,r.bottom-rect.top);
      if(right>left&&bottom>top)occlusions.push({id:el.id,edge,left,right,top,bottom});
    }
  }
  const popover=openHeaderPopover();
  if(popover)measure([popover],"top");
  measure(topControls,"top");
  measure(bottomControls,"bottom");
  if(stickers.visible){
    const picker=viewport.querySelector<HTMLElement>("#sticker-picker");
    if(picker)measure([picker],picker.offsetTop+picker.offsetHeight/2<h/2?"top":"bottom");
  }
  if(creationOpen())measure([creationTools],"bottom");
  return {width:w,height:h,usableWidth,windowWidth:window.innerWidth,windowHeight:window.innerHeight,
    safeInsets:canvasSafeInsets(rect),occlusions};
}
function fit(){fitOrRestore();}
function fitOrRestore(view?:ProjectNames["view"]){
  if(ink.drawing)return;
  pendingView=view;
  fitPending=true;
  size();
}
function size(initial?:{width:number;height:number}){
  const w=initial?.width??viewport.clientWidth,h=initial?.height??viewport.clientHeight,dpr=window.devicePixelRatio || 1;
  if(!w||!h)return;
  const resized=w!==width||h!==height;
  // The compact guide takes a row after the first render. Refit it on resize
  // only while the user has kept the opening camera.
  if(resized&&!embedding?.changing&&!embedding?.embedded&&practice?.visible&&editor.camera===practiceCamera&&!editor.busy&&!textOverlay.active&&!pendingView){
    centerPracticeOnOpen=true;fitPending=true;
  }
  if(resized||ratio!==dpr){
    zoomMotion.cancel();
    if(resized&&hasContact())interruptCanvas(false);
    const shift={x:(w-width)/2,y:(h-height)/2};
    width=w;height=h;ratio=displayRatio=dpr;
    view.size(w,h,dpr);
    if(resized&&!fitPending){if(!boardFind?.resize(shift))editor.pan(shift);}
    else invalidate();
  }
  // An opened board may arrive while the canvas is hidden. Consume its fit once layout exists.
  fitAfterResize();

  function fitAfterResize(){
    if(fitPending){
      zoomMotion.cancel();
      fitPending=false;
      if(pendingView){
        const camera=viewCamera(pendingView,w,h);
        pendingView=undefined;
        editor.setCamera(camera);
        if(desktopFileId)openingView??=captureView(editor.camera,w,h);
        return;
      }
      updateScene();
      const draft=textOverlay.worldBox;
      // A blank Windows canvas has no objects that can intersect a floating
      // control. Its center only needs the already known panel insets.
      const groups=projector.all(scenePatch);
      const area=panelUI&&!groups.length&&!draft
        ?{width:w,height:h,safeInsets:{...panelUI.insets(w),top:0,bottom:0}}:canvasViewport(true);
      const fitted=fitCanvas(groups,area,draft&&boxBounds(draft));
      if(centerPracticeOnOpen&&fitted.zoom<.63)centerPracticeParent();
      else editor.setCamera(fitted);
      if(centerPracticeOnOpen)practiceCamera=editor.camera;
      if(desktopFileId)openingView??=captureView(editor.camera,w,h);
      centerPracticeOnOpen=false;
    }
  }
}
const {themeMedia,systemBars,forcedColors,preference:initialTheme}=readThemeEnvironment();
let themePreference=initialTheme;
let obsidianDark:boolean|undefined;
// Keep window chrome and system bars independent of a fixed canvas color.
let interfaceTheme:WorkspaceTheme="light",activeTheme:WorkspaceTheme="light";
let surfaceState:SurfaceState|undefined;
function syncCanvasSurface(){
  if(!surfaceState)return;
  const resolved=resolveSurface(surfaceState,interfaceTheme,drawingTheme(editor.doc.theme).palette?.paper);
  ui.canvasSurface.set({...surfaceState,...resolved});
  const pattern=ui.canvasBackground.read();
  for(const layer of [view,cameraRaster,stationaryRaster,dragRaster,foregroundRaster])
    layer.setBackground(pattern,resolved.surface);
  const changed=activeTheme!==resolved.theme;
  activeTheme=resolved.theme;
  if(changed)inspectorDraft?.syncTheme?.(activeTheme);
  placement.setTheme(activeTheme);
  view.setTheme(activeTheme);
  pins?.refresh();
  priorPaint=undefined;
  if(mounted)invalidate();
}
bindCanvasBackground(ui,lifetime.signal,()=>{syncSnapping();syncCanvasSurface();});
const sharedSurface=bindSurface(lifetime.signal,state=>{surfaceState=state;syncCanvasSurface();},!!webJoin);
function readThemeEnvironment(){
  const themeMedia=window.matchMedia?.("(prefers-color-scheme: dark)");
  const systemBars=android?(window as Window&{mgCanvasSystemBars?:{postMessage:(theme:WorkspaceTheme)=>void}}).mgCanvasSystemBars:undefined;
  const forcedColors=windows?window.matchMedia("(forced-colors: active)"):undefined;
  let themePreference=parseTheme(lite()?"system":undefined);
  if(!webJoin)try{themePreference=parseTheme(window.localStorage.getItem(THEME_STORAGE_KEY)??themePreference);}catch{/* preference is optional */}
  return {themeMedia,systemBars,forcedColors,preference:themePreference};
}
function syncDesktopTheme(){
  if(desktopFiles)void setDesktopTheme(forcedColors?.matches?null:interfaceTheme)
    .catch(error=>console.warn(mac?tr("无法设置窗口外观。"):tr("无法设置 Windows 窗口外观。"),error));
}
function syncThemeLabel(){
  if(!desktop)return;
  const label=interfaceTheme==="dark"?tr("切换到浅色模式"):tr("切换到深色模式");
  ui.patch("desktop-theme-toggle",{title:label,"aria-label":label});
}
function updateTheme(){
  const resolved=resolveTheme(themePreference,obsidianDark??themeMedia?.matches??false);
  if(document.documentElement)document.documentElement.dataset.workspaceTheme=resolved;
  interfaceTheme=resolved;ui.preferences.changed();
  syncCanvasSurface();
  for(const [mode] of themes)ui.patch("theme-"+mode,{checked:mode===themePreference});
  syncThemeLabel();
  syncDesktopTheme();
  systemBars?.postMessage(resolved);
  invalidate();
}
function chooseTheme(preference:typeof themePreference){
  if(webJoin)return;
  themePreference=preference;
  updateTheme();
  if(obsidian){obsidian.rememberTheme(preference);return;}
  try{window.localStorage.setItem(THEME_STORAGE_KEY,themePreference);}catch{/* still valid for this session */}
}
bindThemeChanges();
function bindThemeChanges(){
  if(webJoin)return;
  for(const [mode] of themes)ui.on("theme-"+mode,"change",event=>{
    if((event.target as HTMLInputElement).checked)chooseTheme(mode);
  });
  if(desktopShell){
    ui.on("desktop-theme-toggle","click",()=>chooseTheme(interfaceTheme==="dark"?"light":"dark"));
  }
  listen(themeMedia,"change",()=>{if(themePreference==="system")updateTheme();});
  listen(forcedColors,"change",syncDesktopTheme);
  listen(window,"storage",event=>{
    if((event.key!==THEME_STORAGE_KEY&&event.key!==null)||event.storageArea!==window.localStorage)return;
    themePreference=parseTheme(event.newValue);
    updateTheme();
  });
}
let drawingChoice=0;
async function requestWriting(id:string,current:()=>boolean){
  const hand=drawingTheme(id).pen?.handwriting;
  if(writingState(hand)==="missing")await refreshWriting();
  if(!current())return;
  const notify=writingState(hand)!=="ready";
  if(notify){showCanvasNotice(tr("正在从 GitHub 下载字体…"));updateStatus();}
  const font=await prepareWriting(id,true);
  if(!current())return;
  if(notify||!font){
    showCanvasNotice(font?tr("字体已就绪"):tr("字体下载失败，请检查网络后点击重试。"));
    updateStatus();
  }
  return font;
}
function syncDrawingTheme(){
  drawingChoice++;
  const active=drawingTheme(editor.doc.theme);
  view.setDrawingTheme(active.id);
  for(const raster of [cameraRaster,stationaryRaster,dragRaster,foregroundRaster])raster.setDrawingTheme(active.id);
  syncCanvasSurface();
  const generation=editor.generation;
  const current=()=>!lifetime.signal.aborted&&editor.generation===generation&&editor.doc.theme===active.id;
  const writing=downloadsWriting&&active.pen?.handwriting?requestWriting(active.id,current):prepareWriting(active.id);
  writing?.then(font=>{if(font&&current())assetPaintChanged();});
  for(const theme of drawingThemes)ui.patch("drawing-theme-"+theme.id,{checked:theme===active});
}
bindDrawingThemes();
function bindDrawingThemes(){
  for(const {id,label,pen} of drawingThemes)ui.on("drawing-theme-"+id,downloadsWriting?"click":"change",async event=>{
    if(!(event.target as HTMLInputElement).checked||lockControlsBusy()||textOverlay.active||closingDesktop)return;
    const generation=editor.generation,choice=++drawingChoice;
    if(downloadsWriting&&pen?.handwriting){
      // Never let an older download override another choice or a different board.
      const current=()=>!lifetime.signal.aborted&&choice===drawingChoice&&generation===editor.generation;
      if(!await requestWriting(id,current)||!current()||lockControlsBusy()||textOverlay.active||closingDesktop)return;
      if(editor.doc.theme===id){assetPaintChanged();return;}
    }
    if(editor.doc.theme!==id)editor.commitEdit({label:"切换绘图风格为"+label,patches:[{op:"setTheme",theme:id}]},generation);
  });
  syncDrawingTheme();
}
updateTheme();
cleanups.push(subscribeLanguage(()=>{
  setSceneLanguage(language());
  if(editor.doc.schemaVersion>=15||editor.doc.order.some((id:Id)=>isTierCard(editor.doc.objects[id]))){
    projector.refreshFonts();lastPick=undefined;scenePatchDirty=true;assetPaintChanged();
  }
  setWorkbenchLanguage?.(language());
  syncIsolation();
  elementNoteBubbles.refreshLabels();
  localPlace=android?tr("此设备"):tr("此浏览器");
  pictureQueueMessage=tr("图片导入队列已满。请稍后重试。");
  syncImportLabel();
  syncThemeLabel();
  updateProjectHeading();
  const keys=shortcuts();
  ui.shortcuts.set(new Shortcuts(keys.platform,keys.apple,keys.serialize()));
  inkTools.refreshLabels();
  layerSearch?.resetNames();
  layersDoc=undefined;
  if(!ui.shareButton.read().active&&!ui.shareButton.read().panel)ui.shareButton.set({caption:tr("共享")});
  if(ui.settingsPage.read()==="project")ui.refreshSettings?.("project");
  // Keep the same session, camera, selection and history. No document commit.
  updateSelectionControls();
  updateChrome();
}));

setPanel(undefined);
restorePanelLayout();
function restorePanelLayout(){
  // Project the saved layout before the first canvas measurement. Connect the
  // commands later, after the workbench has registered the native handlers.
  if(__DESKTOP_LAYOUT__&&panelUI&&!bridgePage){
    layoutController=desktopLayoutController({
      workspace:workspaceRoot,ui,signal:lifetime.signal,initial:webJoin?{layout:defaultLayout(),custom:false,revision:0}:readLayout(),panels:panelUI.apply,
      busy:()=>hasContact()||textOverlay.inComposition||composingLayerSearch||
        !!workspaceRoot.querySelector(".mc-drawer.mc-dragging")||
        !!document.activeElement?.matches("#desktop-filename,:is(#mind-quick-panel,#component-properties,#component-drawer) :is(input,textarea,[contenteditable=true])"),
      prepare(){
        if(hasContact()||textOverlay.inComposition||closingDesktop||reopening||root.querySelector("dialog[open]"))return false;
        textOverlay.finishOutside(null);
        if(textOverlay.active)return false;
        if(zen)toggleZen();
        if(outlineEditor.active)outlineEditor.close();
        if(zen||outlineEditor.active)return false;
        if(creationOpen())setCreationTools(false);
        for(const disclosure of desktopMenus)disclosure.open=false;
        for(const popover of root.querySelectorAll<HTMLElement>(openPopover))hidePopup(popover);
        dismissArrange(false);
        return true;
      },
      notice:message=>showCanvasNotice(message),
      changed(){
        topControls=root.querySelectorAll<HTMLElement>(topSelector);
        bottomControls=root.querySelectorAll<HTMLElement>(bottomSelector);
        layoutContext=[];
        if(layoutController)invalidate();
      },
      menu(kind,only){
        if(desktopMenuBlock())return [];
        return currentDesktopSections(kind,only).flatMap(section=>section.items);
      },
      execute(command){canvas.focus({preventScroll:true});runDesktopCanvasCommand(command);},
    });
    listen(document,"close",()=>layoutController?.update(),true);
  }
}
observeViewportSize(viewport,size,lifetime.signal);
size(layoutController?.initialSize);updateSelectionControls();updateChrome();invalidate();

function local(event:PointerEvent|WheelEvent,bounds=canvas.getBoundingClientRect()):Point {
  return clientToScreen({x:event.clientX,y:event.clientY},{x:bounds.left,y:bounds.top});
}
function topicAppearanceMap(map:MindMap):MindMap|undefined{
  const moved=editor.preview?.objects.get(map.id);
  if(moved?.kind==="mindmap")return mind.displayMap(moved);
}
function inScope(groups:readonly DrawGroup[]){
  return editor.editingGroup?groups.filter(group=>editor.isInEditingScope(group.id)):groups;
}
function pickArea(screen:Point,touch:boolean){
  updateScene();
  const cached=lastPick;
  if(cached&&cached.screen.x===screen.x&&cached.screen.y===screen.y&&cached.touch===touch&&cached.camera===editor.camera&&
    cached.doc===editor.doc&&cached.patch===scenePatch&&cached.visibility===editor.visibilityRevision)return cached;
  const point=screenToWorld(screen,editor.camera),tolerance=(touch?10:5)/editor.camera.zoom;
  const bounds={min:{x:point.x-tolerance,y:point.y-tolerance},max:{x:point.x+tolerance,y:point.y+tolerance}};
  const all=projector.query(bounds,scenePatch),near=inScope(all);
  const hit=hitDetail(near,point,tolerance,editor.camera.zoom);
  // An outside hit cannot be edited, but it is not an empty-canvas double click.
  const outside=!hit&&near.length!==all.length&&!!hitDetail(all,point,tolerance,editor.camera.zoom);
  return lastPick={screen,touch,camera:editor.camera,doc:editor.doc,patch:scenePatch,visibility:editor.visibilityRevision,
    near,point,tolerance,hit,outside};
}
function targetAt(screen:Point,touch=false){
  return pickArea(screen,touch).hit?.group.id;
}
function wireframeAt(screen:Point,touch=false){
  const doc=editor.doc;
  if(!doc.flowGroups)return;
  const {outside,hit,near,point}=pickArea(screen,touch);
  if(outside)return;
  const member=hit?.group.id;
  if(member&&doc.objects[member]?.kind!=="path"){
    const bar=wireframeText(doc,member);
    if(bar)return {bar,field:bar.text};
    return;
  }
  // Padding and older empty bars have no filled hit target. Only consider
  // visible, in-scope outlines, in paint order, respecting objects above them.
  for(let i=near.length-1;i>=0;i--){
    const id=near[i].id;
    if(member&&id!==member)continue;
    const bar=wireframeHeader(doc,flowGroupOf(doc,id));
    if(!bar||!member&&id!==bar.outline.id||bar.text&&editor.isHidden(bar.text.id))continue;
    const field=wireframeFieldAt(bar,point);
    if(field)return {bar,field};
  }
}
function calendarPreview(p:Point){
  const item=editor.doc.objects[targetAt(p)??""];
  if(item?.kind!=="calendar"||editor.groupAt(item.id)){taskLinks.calendarHover();return;}
  const point=screenToWorld(p,editor.camera),hit=calendarHit(item,point);
  if(!hit?.day){taskLinks.calendarHover();return;}
  const view=calendarDayView(item,hit.day,point,editor.camera.zoom);
  taskLinks.calendarHover(typeof view==="object"?{id:item.id,key:view.key}:undefined);
  if(typeof view==="object"){
    const task=memberOf(item,view.key)!;
    return task.text+" · "+task.progress+"%"+(task.group?" · 已绑定":"")+"\n点击方框完成，拖动改期";
  }
  const entries=[...(item.taskLinks??[]).filter(t=>t.date===hit.day).map(t=>t.text),item.entries[hit.day]].filter(Boolean).join("\n");
  return view==="holiday"?calendarHoliday(hit.day,item):typeof view==="number"?item.entries[hit.day].split("\n")[view]:entries;
}
function noteDestination(note:NoteDrag,p:Point,event:PointerEvent){
  const {item,day}=note;
  if(editor.doc.objects[item.id]!==item||editor.isLocked(item.id)||editor.isHidden(item.id)||editor.groupAt(item.id)||
    document.elementFromPoint(event.clientX,event.clientY)!==canvas||targetAt(p)!==item.id)return;
  const to=calendarHit(item,screenToWorld(p,editor.camera))?.day;
  return to===day?undefined:to;
}
function noteLinkAt(screen:Point,id=targetAt(screen),internal=false){
  const item=id?(editor.preview?.objects.get(id)??motion.objects.get(id)??editor.doc.objects[id]):undefined;
  if(!isCard(item)||isTierCard(item)||editor.groupAt(item.id))return;
  const point=worldToLocal(screenToWorld(screen,editor.camera),item);
  if(!internal)return stickyLinkAt(item,point);
  if(!obsidian||!item.label.includes("[")||item.content.kind!=="markdown"&&item.content.kind!=="sticky")return;
  const offset=cardOffsetAt(item,point,true);
  if(offset!==undefined)return obsidian.inlineTarget(item.label,offset);
}
function overAttachmentDownload(item:Extract<BoardObject,{kind:"attachment"}>,screen:Point){
  const box=attachmentDownloadBox(item),{x,y}=worldToLocal(screenToWorld(screen,editor.camera),box);
  return x>=0&&x<=box.width&&y>=0&&y<=box.height;
}
function attachmentActionAt(screen:Point){
  const {hit,point}=pickArea(screen,false);
  if(!hit)return;
  const {id,filePreview:box}=hit.group,item=editor.doc.objects[id];
  if(isCard(item)&&item.content.kind==="markdown"&&item.content.media&&!editor.groupAt(id)){
    const {x,y}=worldToLocal(point,item);
    const file=cardLayout(item).media?.find(m=>!m.image&&x>=m.x&&x<=m.x+m.width&&y>=m.y&&y<=m.y+m.height);
    if(file&&!webJoin)return {id,run:()=>void downloadResource(file.media)};
  }
  if(item?.kind!=="attachment"||item.web||editor.groupAt(id))return;
  if(!webJoin&&overAttachmentDownload(item,screen))return {id,run:downloadAttachment};
  if(box&&previewFormat(item.name)==="mgcanvas"){
    const {x,y}=worldToLocal(point,box),button=projectPreviewButton(box);
    if(x>=button.x&&x<=button.x+button.width&&y>=button.y&&y<=button.y+button.height)return {id,run:previewProject};
  }else if(box)return filesOnCanvas.navigation(id,point);
}
function fileScrollAt(screen:Point){
  if(!filesOnCanvas.hasFrames)return;
  const {hit,point}=pickArea(screen,false);
  if(hit&&editor.groupAt(hit.group.id))return;
  return filesOnCanvas.hit(hit?.group,point);
}
function timelineAt(screen:Point,touch=false){
  const {near,point,tolerance,hit}=pickArea(screen,touch);
  const pick=pickTimeline(near,point,tolerance,hit,mind.selected);
  if(!pick)return;
  const {mapId}=pick.target;
  if(!editor.groupAt(mapId)&&!editor.isLocked(mapId)&&!editor.isHidden(mapId))return pick;
}
// Use the owning contact, including temporary pen-tail erasers. The overlay
// lives in CSS pixels outside the document, exports and tool-preview setting.
function paintInkCursor(){
  const active=ink.eraserPreview;
  const hover=inkArmed&&!ink.drawing&&!rightPress&&!textOverlay.active&&!reopening?inkHover:undefined;
  const contact=ink.laserTip,tip=contact??(inkTools.laser?hover:undefined);
  if(tip){
    laserDot.toggleAttribute("data-hover",!contact);
    laserDot.style.transform="translate3d("+tip.x+"px,"+tip.y+"px,0)";
  }
  if(laserDot.hidden===!!tip)laserDot.hidden=!tip;
  const at=active?.at??(inkTools.eraser?hover:undefined);
  if(!at){if(!eraserRing.hidden)eraserRing.hidden=true;return;}
  const diameter=active?.diameter??inkTools.eraserDiameter,radius=diameter/2;
  const style=eraserRing.style;
  if(style.width!==diameter+"px")style.width=style.height=diameter+"px";
  style.transform="translate3d("+(at.x-radius)+"px,"+(at.y-radius)+"px,0)";
  if(eraserRing.hidden)eraserRing.hidden=false;
}
function sweepEraser(points:readonly Point[],radius:number){
  updateScene();
  for(let i=points.length===1?0:1;i<points.length;i++){
    const from=points[Math.max(0,i-1)],to=points[i];
    const bounds={min:{x:Math.min(from.x,to.x)-radius,y:Math.min(from.y,to.y)-radius},
      max:{x:Math.max(from.x,to.x)+radius,y:Math.max(from.y,to.y)+radius}};
    for(const group of projector.query(bounds)){
      if(!editor.isInEditingScope(group.id)||erasedInk.has(group.id)||editor.isHidden(group.id)||editor.isLocked(group.id)||editor.groupAt(group.id))continue;
      const item=objectById(editor.doc,group.id);
      if(item?.kind!=="ink")continue;
      const shape=group.items[0];
      if(shape?.kind==="ink"&&eraserHitsInk(shape.points,from,to,radius))erasedInk.set(group.id,item);
    }
  }
}
function applyInkActions(actions:readonly InkAction[]){
  const before=editor.doc;
  let update=false;
  for(const action of actions){
    if(!applyNavigationOrPreview(action))applyStrokeChange(action);
  }

  function applyNavigationOrPreview(action:InkAction){
    if(action.kind==="nav"){
      const p=action.pointer;
      if(action.phase==="down")editor.down(p.id,"touch",p.at,undefined,true);
      else if(action.phase==="move")editor.move(p.id,p.at);
      else if(action.phase==="up")editor.up(p.id,p.at);
      else editor.pointerCancelled(p.id);
    }else if(action.kind==="nav-reset")editor.resetPointers();
    else if(action.kind==="pan")editor.pan(action.delta);
    else if(action.kind==="pan-start"||action.kind==="pan-end"){
      if(action.kind==="pan-start"){soundPlayer.liftPen();laser.end();}
      updateChrome();
    }else if(action.kind==="laser-motion"){
      laser.move(action.points);
    }else if(action.kind==="laser-start"||action.kind==="laser-cancel"||action.kind==="laser-end"){
      if(action.kind==="laser-end")laser.end();
      if(action.kind==="laser-cancel")laser.cancel();
      update=true;
    }else if(action.kind==="stroke-start"||action.kind==="stroke-update"){
      if(action.kind==="stroke-start"){laser.clear();erasedInk.clear();inkGeneration=editor.generation;update=true;}
      // Only use accepted pen samples, after palm rejection and raw/move deduplication.
      if(soundPlayer.inkEnabled&&!ink.erasing&&!reopening){
        const draft=ink.draft,sample=draft?.samples.at(-1);
        if(draft&&sample)soundPlayer.write(sample,editor.camera.zoom,isHighlighter(draft.brushVersion)?"marker":"pen",ink.sampleTime);
      }
    }
    else if(action.kind==="erase-sweep"){
      const beforeSweep=erasedInk.size;
      sweepEraser(action.points,action.radius);
      if(soundPlayer.eraserEnabled&&!reopening){
        const point=action.points.at(-1)!;
        soundPlayer.write([point.x,point.y,ink.eraserPressure],editor.camera.zoom,"eraser",ink.sampleTime,erasedInk.size>beforeSweep);
      }
    }else return false;
    return true;
  }

  function applyStrokeChange(action:InkAction){
    if(action.kind==="erase-commit"){
      soundPlayer.liftPen();
      const generation=inkGeneration,targets=[...erasedInk.values()];
      erasedInk.clear();inkGeneration=undefined;update=true;
      if(generation===editor.generation&&!reopening&&targets.length&&targets.every(item=>objectById(editor.doc,item.id)===item)){
        writingInk=true;
        const ids=new Set(targets.map(item=>item.id));
        try{editor.commitEdit({label:"擦除手写笔迹",patches:[
          ...targets.map(item=>({op:"removeObject" as const,id:item.id})),...removedEndpointPatches(editor.doc,ids,editor.deleteConnectedLines)
        ]},generation);}
        finally{writingInk=false;}
      }
    }
    else if(action.kind==="stroke-commit"){
      soundPlayer.liftPen();
      const generation=inkGeneration;inkGeneration=undefined;update=true;
      if(generation&&generation===editor.generation&&!reopening){
        const pieces=action.preceding?[...action.preceding,action.stroke]:[action.stroke];
        const objects=pieces.map(stroke=>({id:allocateId("ink"),kind:"ink" as const,...stroke}));
        writingInk=true;
        try{
          const selected=inkArmed?objects.map(o=>o.id):undefined;
          if(!editor.commitEdit({label:"添加手写笔迹",patches:objects.map(value=>({op:"putObject",value}))},generation,selected))
            savedHint=tr("无法添加笔迹，可能已达到项目容量。");
        }finally{writingInk=false;}
      }
    }else if(action.kind==="stroke-cancel"){
      soundPlayer.liftPen();
      erasedInk.clear();inkGeneration=undefined;update=true;
      if(action.reason==="sample-limit")savedHint=tr("这笔太长，未保存。请分几笔写。");
    }
  }
  if(update){
    if("onpointerrawupdate" in canvas){
      if(ink.draft)listen(canvas,"pointerrawupdate",onRawInkMotion,{passive:true});
      else canvas.removeEventListener("pointerrawupdate",onRawInkMotion);
    }
    // Pointer cancellation can leave the same selected stroke and history in place.
    // Retire its old form on contact, then restore a fresh one when contact ends.
    if(editor.doc===before&&editor.selectedIds.length===1&&editor.doc.objects[editor.selectedIds[0]]?.kind==="ink")updateSelectionControls();
    updateChrome();
  }
  if(actions.length&&actions[0].kind!=="laser-motion")invalidate();
}
function refreshPath(){updateChrome();invalidate();}
function beginPathMode(item?:VectorPath,polygon?:{first?:Point}){
  if(reopening||textOverlay.active||editor.busy||ink.drawing||item&&(item!==editor.doc.objects[item.id]||editor.isLocked(item.id)))return;
  stickers.dismiss();
  setInkMode(false);exitMind();setFlowMode();armText(false);editor.setTool("select");editor.select(item?.id);
  if(polygon)paths.startPolygon(polygon.first);else paths.start(item);
  setPanel(undefined);canvas.focus({preventScroll:true});refreshPath();
}
function endPath(closed:boolean){
  if(paths.mode==="anchors"){if(!paths.pointer)paths.cancel();}
  else paths.finish(closed);
  refreshPath();canvas.focus({preventScroll:true});
}
ui.on("tool-path","click",()=>{
  if(paths.mode==="draw"){paths.cancel();refreshPath();}else beginPathMode();
});

ui.on("path-segment","change",()=>{
  paths.choose(Number(segmentPicker.value)-1);segmentPicker.value=String(paths.segment+1);refreshPath();
});
const pathPart=required<HTMLSelectElement>("path-part");
ui.on("path-part","change",()=>{
  const part=pathPart.value;
  if(!paths.pointer&&(part==="auto"||part==="vertex"||part==="out"||part==="in"))paths.part=part;
  canvas.focus({preventScroll:true});refreshPath();
});
ui.on("path-insert","click",()=>{paths.armInsert();canvas.focus({preventScroll:true});refreshPath();});
ui.on("path-convert","click",()=>{paths.toggle();canvas.focus({preventScroll:true});refreshPath();});
ui.on("path-finish","click",()=>endPath(false));
ui.on("path-close","click",()=>endPath(true));
function releasePathPointer(id?:number){
  if(id!==undefined&&canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);
}
function cancelPathStep(){
  const id=paths.pointer?.id;
  if(paths.inserting)paths.stopInsert();else paths.cancel();
  releasePathPointer(id);refreshPath();
}
ui.on("path-cancel","click",()=>{cancelPathStep();canvas.focus({preventScroll:true});});
function resetInspectorForCanvas(){
  return inspectorDraft?.reset()??false;
}
function setInkMode(active:boolean){
  multiSelect=false;
  if(active)paths.cancel();
  if(!active)applyInkActions(ink.interrupt());
  if(inkArmed===active||active&&(textOverlay.active||reopening))return;
  resetInspectorForCanvas();
  if(active){
    stickers.dismiss();
    exitMind();setFlowMode();armText(false);nodeTap=undefined;editor.resetPointers();editor.setTool("select");editor.select();
    dismissArrange();canvas.focus({preventScroll:true});
  }
  inkArmed=active;updateChrome();invalidate();
}
ui.on("tool-ink","click",()=>setInkMode(!inkArmed));
ui.on("ink-finger","click",()=>{
  if(ink.drawing)return;
  fingerInk=!fingerInk;updateChrome();canvas.focus({preventScroll:true});
});
function penEraser(event:PointerEvent):boolean{
  return event.pointerType==="pen"&&(event.button===5||(event.buttons&32)!==0);
}
function middleInkPan(event:PointerEvent,phase:"down"|"move"|"up",point?:Point):boolean{
  if((!inkArmed&&!ink.drawing)||reopening||event.pointerType!=="mouse")return false;
  const middle=phase!=="up"&&((event.buttons&4)!==0||phase==="down"&&event.button===1);
  if(!middle&&!ink.panning)return false;
  const mouse:InkPointer={id:event.pointerId,device:"mouse",at:point??local(event),pressure:event.pressure,
    primaryTip:(event.buttons&1)!==0,timeStamp:event.timeStamp};
  event.preventDefault();
  if(!ink.panning){
    applyInkActions(ink.beginPan(mouse));
    canvas.focus({preventScroll:true});
    try{canvas.setPointerCapture(mouse.id);}catch{applyInkActions(ink.cancel(mouse.id));}
  }else{
    applyInkActions(ink.panTo(mouse));
    if(!middle)applyInkActions(ink.endPan(mouse,{camera:editor.camera,fingerInk,laser:inkArmed&&inkTools.laser,brush:inkTools.brush(),
      eraserDiameterCss:inkTools.eraser?inkTools.eraserDiameter:undefined}));
  }
  return true;
}
function inkDown(event:PointerEvent):boolean{
  const id=event.pointerId,device=event.pointerType||"mouse";
  if(ink.owns(id))return true;
  if(stickers.armed&&device==="pen"&&event.button===0&&!ink.drawing)return false;
  if(!inkArmed&&!ink.drawing&&device!=="pen")return false;
  if(textOverlay.active||reopening)return true;
  if(device!=="pen"&&device!=="touch"&&device!=="mouse")return true;
  const hardwareEraser=penEraser(event);
  const eraser=hardwareEraser||inkArmed&&inkTools.eraser;
  if(device==="pen"&&!inkArmed&&!ink.drawing){
    // End an in-flight canvas gesture before the pen takes ownership.
    endRightPan();
    paths.cancelPointer();
    if(flow.pointer)flow.cancel();
    mind.cancelPointer();
    textPointer=undefined;nodeTap=undefined;
    editor.resetPointers();
  }
  const pointer:InkPointer={id,device,at:local(event),primaryTip:event.button===0||hardwareEraser,pressure:event.pressure,timeStamp:event.timeStamp};
  applyInkActions(ink.down(pointer,{camera:editor.camera,fingerInk,pressureCurve:selectedCurve(ui.inkPressure.read()),
    brush:inkTools.brush(),laser:inkArmed&&inkTools.laser,eraserDiameterCss:eraser?inkTools.eraserDiameter:undefined}));
  if(ink.owns(id)){
    if(device!=="touch")canvas.focus({preventScroll:true});
    event.preventDefault();captureCanvas(event);
  }
  return true;
}
function moveRightPan(press:RightPress,point:Point){
  const from=press.lastPanPoint??press.start;
  const delta={x:point.x-from.x,y:point.y-from.y};
  if(!press.lastPanPoint&&Math.hypot(delta.x,delta.y)<3)return;
  if(!press.lastPanPoint)canvas.style.cursor="grabbing";
  press.lastPanPoint=point;
  editor.pan(delta);
}
function endRightPan(){
  const press=rightPress;
  if(!press)return;
  rightPress=undefined;
  if(canvas.hasPointerCapture(press.id))canvas.releasePointerCapture(press.id);
  if(press.lastPanPoint)updateChrome();
}
listen(canvas,"pointerdown",event=>{
  if(pictureGrips.dragging){event.preventDefault();return;}
  pictureGrips.select();
  inkHover=undefined;paintInkCursor();
  if(taskLinks.dragging)taskLinks.cancel();
  zoomMotion.cancel();
  penCanvasPress=event.pointerType==="pen";
  touchMenuPress=undefined;
  if(rightPress&&!penCanvasPress)return;
  flushPointerPreview();
  filesOnCanvas.hover();
  hoverPoint=undefined;canvas.removeAttribute("title");requestPointerFeedback();
  if(event.pointerType==="mouse"){
    rightContextPointer=event.button===2?event.pointerId:undefined;
    if(event.button===2){
      event.preventDefault();
      if(lockControlsBusy()||ink.panning)return;
      textOverlay.finishOutside(canvas);
      if(textOverlay.active)return;
      try{canvas.setPointerCapture(event.pointerId);}catch{return;}
      rightPress={id:event.pointerId,start:local(event)};
      return;
    }
  }
  if(middleInkPan(event,"down"))return;
  const editingCamera=editor.camera;
  const finishedText=textOverlay.finishOutside(canvas);
  // A tap that restores the overview must not pick a different object under that pixel.
  if(finishedText&&editingCamera.zoom!==editor.camera.zoom){
    event.preventDefault();canvas.focus({preventScroll:true});return;
  }
  startCanvasPointer(event,finishedText);
});
function captureCanvas(event:PointerEvent){
  try{canvas.setPointerCapture(event.pointerId);}
  catch{cancelPointer(event);}
}
// The corner handle starts a regular object drag. Dragging inside the grid selects cells.
bindTablePress();
function bindTablePress(){
  if(desktopShell)listen(viewport,"pointerdown",event=>{
    if(!desktop)return;
    if(event.button!==0||!(event.target instanceof Element)||!event.target.closest(".table-whole"))return;
    const table=tables.table;
    if(!table||!wholePathMode()||editor.busy||editor.selectionLocked||reopening)return;
    event.preventDefault();resetInspectorForCanvas();
    tables.select();canvas.focus({preventScroll:true});
    editor.down(event.pointerId,event.pointerType,local(event),table.id,false);
    captureCanvas(event);
  });
}
function extendCellSelection(drag:CellDrag,p:Point,pointerId:number){
  const item=editor.doc.objects[drag.id];
  if(item?.kind!=="table"||editor.isLocked(drag.id)||reopening)return;
  if(!drag.dragging){
    drag.dragging=true;
    editor.pointerCancelled(pointerId);
    if(editor.selection!==drag.id)editor.select(drag.id);
  }
  if(tables.table?.id!==drag.id)return;
  const focus=cellAt(item,screenToWorld(p,editor.camera)),range=tables.range;
  if(focus&&(tables.axis||range?.anchor!==drag.anchor||range.focus.row!==focus.row||range.focus.col!==focus.col))
    tables.select(cellRange(focus,drag.anchor));
}
function startCanvasPointer(event:PointerEvent,finishedText:boolean){
  if(preparePointerInput())return;
  event.preventDefault();
  if(android||event.pointerType!=="touch")canvas.focus({preventScroll:true});
  const p=local(event),touch=event.pointerType==="touch";
  const first=activePointer();
  if(handleAdditionalPointer())return;
  if(handleReadOnlyPress())return;
  if(handleToolPress())return;
  nodeTap=undefined;
  if(handleSummaryPress())return;
  if(handleMultiPress())return;
  const {handle,mindPress}=selectionPress();
  const {flowPress,copyTarget}=connectionPress();
  const {topic,root,plainTap,renameOnTap}=topicPress();
  const {attachment,scroll}=attachmentPress();
  if(handleFileScroll())return;
  const {sameTopic,foldMap,foldTarget,repeating,datePick,dateTarget}=topicTargets();
  armTaskLink();
  const generation=editor.generation;
  const timelineTap=dateTarget?{id:event.pointerId,start:p,finish:()=>{
    if(generation===editor.generation)openTimelineEditor(dateTarget);
  }}:undefined;
  if(!pressHandleOrAttachment()&&!pressTopicControl()&&!pressTopicOrConnector()&&pressBoardItem())return;

  function pressHandleOrAttachment(){
    if(handle){
      if("rotate" in handle||"textEdge" in handle||"divider" in handle||isResizeSide(handle.corner)){flow.clearHover();canvas.focus({preventScroll:true});}
      editor.down(event.pointerId,event.pointerType,p,handle.id,false,false,handle);
    }else if(copyTarget&&(!topic||root)){
      editor.down(event.pointerId,event.pointerType,p,copyTarget,false,event.shiftKey,"copy");
    }else if(flowPress&&flow.mode==="connect"&&flow.down(event.pointerId,event.pointerType,p)){
      updateChrome();invalidate();
    }else if(attachment){
      const expected=editor.generation;
      nodeTap={id:event.pointerId,start:p,finish:()=>{if(expected===editor.generation)attachment.run(attachment.id);}};
      editor.down(event.pointerId,event.pointerType,p,attachment.id,false);
    }else return false;
    return true;
  }

  function pressTopicControl(){
    if(foldTarget&&foldMap||repeating){
      nodeTap={id:event.pointerId,start:p,fixed:true,finish:release=>{
        if(repeating||!foldTarget||!foldMap||generation!==editor.generation||getMap(editor,foldMap.id)!==foldMap||
          editor.isLocked(foldMap.id)||editor.isHidden(foldMap.id))return;
        expandedBadge={at:p,time:release.timeStamp};
        enterMind(foldTarget);
        if(foldTopic(editor,foldTarget))revealMindTopic(foldTarget);
      }};
      editor.down(event.pointerId,event.pointerType,p,undefined,false);
    }else if(dateTarget&&datePick?.grip&&(!touch||mind.selected?.mapId===dateTarget.mapId)&&
        mind.downTimeline(event.pointerId,event.pointerType,p,dateTarget,datePick.grip,dateTarget.kind==="add"?dateTarget.date:undefined,
          dates=>openTimelineEditor(dateTarget.kind==="add"?{...dateTarget,...dates}:dateTarget))){
      touchMenuPress=undefined;flow.clearHover();requestPointerFeedback();
    }else if(timelineTap&&topic?.mapId!==dateTarget?.mapId){
      nodeTap=timelineTap;editor.down(event.pointerId,event.pointerType,p,undefined,false);
    }else return false;
    return true;
  }

  function pressTopicOrConnector(){
    if(touch&&topic&&!flow.mode&&!sameTopic&&!editor.selectedTopics.get(topic.mapId)?.has(topic.topicId)&&
        !(root&&editor.selectedIds.includes(root.mapId)&&!mind.selected)){
      // Touching an unselected branch must not move the map or reparent it.
      nodeTap=timelineTap??{id:event.pointerId,start:p,finish:()=>enterMind(topic)};
      editor.down(event.pointerId,"touch",p,undefined,true);
    }else if(root&&!event.shiftKey){
      // Publish a new map selection with its root already focused. A drag still moves
      // the whole map, and dragging within the current map keeps its prior selection.
      const changeMap=editor.selectedIds.length!==1||editor.selection!==root.mapId;
      if(changeMap){
        if(timelineTap)editor.select(root.mapId);
        else enterMind(root);
      }
      nodeTap=timelineTap??{id:event.pointerId,start:p,beginDrag:changeMap?exitMind:undefined,finish:()=>{
        if(!changeMap)enterMind(root);
        if(renameOnTap&&sameTopic)requestTopic();
      }};
      editor.down(event.pointerId,event.pointerType,p,root.mapId,false);
    }else if(mindPress&&mind.down(event.pointerId,event.pointerType,p,event.shiftKey)){
      if(timelineTap)nodeTap=timelineTap;
      else if(renameOnTap&&sameTopic)nodeTap={id:event.pointerId,start:p,finish:()=>requestTopic()};
      invalidate();
    }else if(flowPress&&flow.mode!=="connect"&&flow.down(event.pointerId,event.pointerType,p)){
      updateChrome();invalidate();
    }else return false;
    return true;
  }

  function pressBoardItem(){
    const header=renameOnTap&&!mind.armed&&!flow.mode?wireframeAt(p,touch):undefined;
    const hit=header?.bar.text?.id??header?.bar.outline.id??targetAt(p,touch),item=hit?editor.doc.objects[hit]:undefined;
    prepareTimerTap();
    prepareCalendarTap();
    if(startGanttDrag())return true;
    const extendTable=Boolean(item&&item.kind==="table"&&event.shiftKey&&tables.table?.id===item.id&&tables.range);
    prepareTableTap();
    const follow=mindPress&&!mind.armed&&!flow.mode&&!finishedText&&!event.shiftKey&&!event.altKey&&hit;
    const localLink=follow&&obsidian&&(event.ctrlKey||event.metaKey)&&noteLinkAt(p,hit,true);
    const link=localLink||follow&&noteLinkAt(p,hit);
    if(!prepareTierTap()&&!prepareCalculatorTap()&&!prepareCardTap())prepareLabelTap();
    editor.down(event.pointerId,event.pointerType,p,hit,space||event.button===1,event.shiftKey&&!extendTable);
    return false;

    function prepareTimerTap(){
      if(item?.kind==="timer"&&renameOnTap&&!mind.armed&&!flow.mode&&!editor.groupAt(item.id)&&!editor.isLocked(item.id)&&
        (editor.selectedIds.length<=1||!editor.selectedIds.includes(item.id))){
        const command=timers?.hit(item,screenToWorld(p,editor.camera));
        if(command!==undefined)nodeTap={id:event.pointerId,start:p,finish:()=>{
          if(editor.generation===generation&&!reopening)timers?.activate(item,command);
        }};
      }
    }

    function prepareCalendarTap(){
      if(item?.kind==="calendar"&&renameOnTap&&!mind.armed&&!flow.mode&&!editor.groupAt(item.id)&&!editor.isLocked(item.id)&&
        (editor.selectedIds.length<=1||!editor.selectedIds.includes(item.id))){
        const point=screenToWorld(p,editor.camera),action=calendarHit(item,point);
        const view=action?.day?calendarDayView(item,action.day,point,editor.camera.zoom):undefined;
        const note=action?.day&&(typeof view==="number"||typeof view==="object")&&(!touch||editor.selection===item.id)?
          {item,day:action.day,index:typeof view==="number"?view:-1,key:typeof view==="object"?view.key:undefined,dragging:false}:undefined;
        if(action)nodeTap={id:event.pointerId,start:p,note,fixed:desktop&&!touch&&!!action.day&&!note,finish:release=>{
          if(editor.doc.objects[item.id]!==item||editor.selection!==item.id||editor.busy||reopening)return;
          if(action.today)dayEditor.today(item.id);
          if(action.day){
            dayEditor.guardTap(release);
            if(typeof view==="object"){
              const ref={id:item.id,key:view.key};
              if(view.toggle)taskLinks.inspector.toggle(ref);else if(!lite())taskLinks.inspector.overview(ref);else proHint();
            }else dayEditor.open(item,action.day,view==="write"?"list":view);
          }
          else if(action.month&&action.month!==item.month)editor.commitEdit({label:"切换日历月份",
            patches:[{op:"putObject",value:calendarMonth(item,action.month)}]},editor.generation);
        }};
      }
    }

    function startGanttDrag(){
      if(isChart(item)&&mindPress&&!mind.armed&&!flow.mode&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&
         !editor.isLocked(item.id)&&!editor.groupAt(item.id)&&(editor.selectedIds.length<=1||!editor.selectedIds.includes(item.id))){
        const chart=chartFor(editor,item),cell=chartHit(chart,screenToWorld(p,editor.camera));
        if(cell){
          const task=chart.tasks[cell.index];
          nodeTap={id:event.pointerId,start:p,fixed:cell.kind!=="bar"||!canEditChart(editor,chart,task?.id),finish:()=>{
            if(!currentChart(editor,chart)||editor.selection!==item.id||editor.busy)return;
            if(task&&ganttSelection.current?.id!==task.id)selectGanttRow(item.id,task.id);
            if(cell.kind==="open"&&isGantt(item)&&item.interaction.command==="script")expandChart(item);
            else chartEditor.tap(chart,cell);
          }};
          if(cell.kind==="bar"&&canEditChart(editor,chart,task.id)){
            // The session selects the chart on down. Keep the task visible until a real drag starts.
            editor.down(event.pointerId,event.pointerType,p,item.id,false,false,{id:item.id,range:cell.drag});
            selectGanttRow(item.id,task.id);
            if(desktop)nodeTap.beginDrag=selectGanttChart;
            captureCanvas(event);return true;
          }
        }
      }
      return false;
    }

    function prepareTableTap(){
      if(item&&item.kind==="table"&&!editor.groupAt(item.id)&&mindPress&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&(!event.shiftKey||extendTable)&&
        !editor.isLocked(item.id)&&(editor.selectedIds.length<=1||!editor.selectedIds.includes(item.id))){
        const at=cellAt(item,screenToWorld(p,editor.camera));
        const cells=at&&desktop&&(!touch||tables.range)?{id:item.id,anchor:extendTable?tables.range!.anchor:at,dragging:false}:undefined;
        if(at)nodeTap={id:event.pointerId,start:p,cells,finish:()=>{
          if(tables.table?.id===item.id)tables.tap(at,extendTable,!finishedText);
        }};
      }
    }

    function prepareTierTap(){
      if(renameOnTap&&!mind.armed&&!flow.mode&&isTierCard(item)&&tierEditable(item)&&
        (editor.selectedIds.length<=1||!editor.selectedIds.includes(item.id))){
        const action=tierHit(item,screenToWorld(p,editor.camera));
        if(action)nodeTap={id:event.pointerId,start:p,tier:action.kind==="edit"?{card:item,from:action.slot}:undefined,
          finish:()=>{if(editor.selection===item.id)openTierEditor(item,action);}};
      }else return false;
      return true;
    }

    function prepareCalculatorTap(){
      if(plainTap&&!mind.armed&&!flow.mode&&isCard(item)&&item.content.kind==="calculator"&&!editor.groupAt(item.id)&&
         (editor.selectedIds.length<=1||!editor.selectedIds.includes(item.id))){
        const point=worldToLocal(screenToWorld(p,editor.camera),item);
        const result=cardLayout(item).glyphs.find(g=>g.result&&point.x>=g.x-12&&point.x<=g.x+g.width+12&&
          point.y>=g.baseline-g.size*1.15&&point.y<=g.baseline+g.size*.45)?.result;
        if(result)nodeTap={id:event.pointerId,start:p,finish:()=>{
          if(editor.doc.objects[item.id]===item)void copyCode(result,"calculator");
        }};
        // Keep the header for selection and dragging. A tap on the body places the caret on release.
        else if(point.y>=calculatorMetrics(item.width,item.content.fontSize).header&&!editor.isLocked(item.id)){
          nodeTap={id:event.pointerId,start:p,finish:()=>{
            if(editor.doc.objects[item.id]===item&&editor.selection===item.id)startCard(item,p);
          }};
        }
      }else return false;
      return true;
    }

    function prepareCardTap(){
      if(link&&item){
        const open=event.ctrlKey||event.metaKey;
        nodeTap={id:event.pointerId,start:p,finish:release=>{
          if(!event.isTrusted||!release.isTrusted||release.shiftKey||release.altKey||open!==(release.ctrlKey||release.metaKey))return;
          const end=local(release);
          if(editor.doc.objects[item.id]!==item||targetAt(end,touch)!==item.id||noteLinkAt(end,item.id,!!localLink)!==link)return;
          if(localLink)obsidian?.follow(localLink);
          else void activateStickyLink(link,open);
        }};
      }else if(mindPress&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&isCard(item)&&!editor.groupAt(item.id)&&(item.content.kind==="markdown"||!item.label)&&!editor.isLocked(item.id)&&
        !obsidian?.noteTarget(item.label)&&cardOffsetAt(item,worldToLocal(screenToWorld(p,editor.camera),item),true)!==undefined){
        nodeTap={id:event.pointerId,start:p,finish:()=>startCard(item,p)};
      }else return false;
      return true;
    }

    function prepareLabelTap(){
      if(header&&item){
        nodeTap={id:event.pointerId,start:p,finish:()=>{
          if(generation===editor.generation&&editor.doc.objects[item.id]===item&&editor.selectedIds.includes(item.id))
            startWireframeField(header.bar,header.field);
        }};
      }else if(renameOnTap&&item&&!isChart(item)&&!editor.groupAt(item.id)&&item.id===editor.selection&&editor.selectedIds.length===1&&!editor.isLocked(item.id)){
        // A selected note card normally enters text editing on pointerup, before dblclick.
        if(item.kind==="shape"&&!(obsidian&&item.content&&obsidian.noteTarget(item.label)))
          nodeTap={id:event.pointerId,start:p,finish:()=>startFlowLabel(item,p)};
        if(item.kind==="text")nodeTap={id:event.pointerId,start:p,finish:()=>startText(item)};
      }
    }
  }
  preparePictureTap();
  captureCanvas(event);

  function preparePointerInput():boolean{
    if(event.pointerType==="pen"?event.button!==0&&!penEraser(event):event.button!==0&&event.button!==1)return true;
    resetInspectorForCanvas();
    if(event.button===0&&!space&&!propertyPress)desktopProperties?.leaveDetail();
    if(ganttSelection.current&&event.button===0&&!space)selectGanttChart();
    if(!editor.readOnly&&inkDown(event))return true;
    if(textOverlay.active)return true;
    return false;
  }

  function activePointer(){
    return paths.pointer??textPointer??flow.pointer??mind.pointer??filesOnCanvas.drag??summaries.pointer;
  }

  function handleAdditionalPointer():boolean{
    // A tool may own the first contact. Transfer both at their current positions,
    // before any hit testing or tool-specific action for the second contact.
    if(touch&&(editor.busy||first?.type==="touch")){
      nodeTap=undefined;
      if(first&&first.id!==event.pointerId){
        paths.cancelPointer();flow.cancelPointer();mind.cancelPointer();textPointer=undefined;filesOnCanvas.drag=undefined;
        summaries.cancelPointer();
        editor.down(first.id,"touch",first.current,undefined,true);
      }
      editor.down(event.pointerId,"touch",p,undefined,true);
      captureCanvas(event);updateChrome();invalidate();return true;
    }
    if(first&&first.type!==event.pointerType)return true;
    return false;
  }

  function handleReadOnlyPress():boolean{
    if(editor.readOnly){
      const browse=!editor.busy&&!first&&!space&&event.button===0;
      const scroll=browse&&fileScrollAt(p);
      nodeTap=undefined;
      if(scroll&&(scroll.track||touch))filesOnCanvas.begin(scroll,event.pointerId,event.pointerType,p,editor.camera.zoom);
      else{
        const attachment=browse&&attachmentActionAt(p);
        if(attachment)nodeTap={id:event.pointerId,start:p,finish:()=>attachment.run(attachment.id)};
        else if(webJoin&&browse)nodeTap={id:event.pointerId,start:p,finish:release=>{
          if(editor.readOnly)editor.select(targetAt(p,touch),release.shiftKey);
        }};
        editor.down(event.pointerId,event.pointerType,p,undefined,true);
      }
      captureCanvas(event);return true;
    }
    return false;
  }

  function handleToolPress():boolean{
    if(paths.mode){
      if(first)return true;
      if(event.button===0&&!space&&paths.down(event.pointerId,event.pointerType,p)){
        canvas.focus({preventScroll:true});captureCanvas(event);refreshPath();return true;
      }
      paths.cancel();refreshPath();
    }
    if(textArmed||stickers.armed){
      if(editor.busy||space||event.button===1)editor.down(event.pointerId,event.pointerType,p,undefined,true);
      else if(!first&&event.button===0)textPointer={id:event.pointerId,type:event.pointerType,start:p,current:p};
      else return true;
      captureCanvas(event);return true;
    }
    return false;
  }

  function handleSummaryPress():boolean{
    if(!first&&!editor.busy&&!space&&event.button===0&&editor.tool==="select"&&!mind.armed&&!flow.mode&&!taskLinks.pick.active){
      const hit=editor.doc.schemaVersion>=15?pickArea(p,touch).hit:undefined;
      if(summaries.picking){
        const topic=mind.at(p,touch);
        if(!topic&&summaries.expandDraftBadge(p))return true;
        if(topic)nodeTap={id:event.pointerId,start:p,finish:()=>summaries.toggle(topic)};
        editor.down(event.pointerId,event.pointerType,p,undefined,true);
        captureCanvas(event);return true;
      }
      if(!multiSelect&&!event.shiftKey&&hit?.summary&&summaries.down(hit.group.id,hit.summary,event,p)){
        if(summaries.pointer)captureCanvas(event);
        return true;
      }
      if(summaries.active){summaries.clear();updateChrome();}
      else summaries.point();
    }
    return false;
  }

  function handleMultiPress():boolean{
    if(multiSelect&&!space&&event.button===0&&!editor.busy){
      if(touch&&!finishedText)touchMenuPress={id:event.pointerId,point:p,time:event.timeStamp};
      const topic=mind.at(p,touch);
      if(topic){
        nodeTap={id:event.pointerId,start:p,finish:()=>editor.toggleTopic(topic.mapId,topic.topicId)};
        editor.down(event.pointerId,event.pointerType,p,undefined,true);
      }else editor.down(event.pointerId,event.pointerType,p,targetAt(p,touch),false,false,"multi");
      captureCanvas(event);return true;
    }
    return false;
  }

  function selectionPress(){
    const handle=!first&&!editor.busy&&!space&&event.button===0?boxHandleAt(p,touch,event.shiftKey,!event.altKey&&!event.ctrlKey&&!event.metaKey,event.pointerType==="pen"):undefined;
    const mindPress=!first&&!editor.busy&&!space&&event.button===0&&(!event.shiftKey||!mind.armed)&&editor.tool==="select"&&
      (!flow.mode||flow.mode==="connect")&&!flow.working;
    return {handle,mindPress};
  }

  function connectionPress(){
    const flowPress=!mind.armed&&!mind.active&&!editor.busy&&!space&&event.button===0&&(!event.shiftKey||flow.mode)&&editor.tool==="select";
    const copyTarget=dragAlt(event)&&(!desktop||!localSelection())&&!handle&&!first&&!editor.busy&&!space&&event.button===0&&editor.tool==="select"&&
      !mind.armed&&!flow.working&&(!flow.mode||flow.mode==="connect")?targetAt(p,touch):undefined;
    return {flowPress,copyTarget};
  }

  function topicPress(){
    const topic=mindPress&&!mind.armed?mind.at(p,touch):undefined;
    const root=topic&&getMap(editor,topic.mapId)?.rootId===topic.topicId?topic:undefined;
    const plainTap=mindPress&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey;
    const renameOnTap=plainTap&&!finishedText;
    return {topic,root,plainTap,renameOnTap};
  }

  function attachmentPress(){
    const attachment=renameOnTap&&!handle&&!mind.armed&&!flow.mode?attachmentActionAt(p):undefined;
    const scroll=renameOnTap&&!handle&&!mind.armed&&!flow.mode?fileScrollAt(p):undefined;
    return {attachment,scroll};
  }

  function handleFileScroll():boolean{
    if(touch&&renameOnTap&&!handle&&!mind.armed&&!flow.mode){
      touchMenuPress={id:event.pointerId,point:p,time:event.timeStamp};
    }
    if(scroll&&(scroll.track||touch)){
      filesOnCanvas.begin(scroll,event.pointerId,event.pointerType,p,editor.camera.zoom);
      captureCanvas(event);return true;
    }
    return false;
  }

  function topicTargets(){
    const sameTopic=topic&&mind.selected?.mapId===topic.mapId&&mind.selected.topicId===topic.topicId;
    const foldMap=renameOnTap&&topic&&!flow.mode&&!handle&&!multiSelect?getMap(editor,topic.mapId):undefined;
    const foldTarget=foldMap&&topic&&hitTopicFold(mind.displayMap(foldMap),topic.topicId,screenToWorld(p,editor.camera),motion.topics.liveRows(foldMap.id))?topic:undefined;
    const repeating=renameOnTap&&repeatBadgeTap(p,event.timeStamp);
    const datePick=renameOnTap&&!mind.armed&&!flow.mode&&!handle&&!foldTarget?timelineAt(p,touch):undefined;
    const dateTarget=datePick?.target;
    return {sameTopic,foldMap,foldTarget,repeating,datePick,dateTarget};
  }

  function armTaskLink(){
    if(!lite()&&renameOnTap&&!handle&&!mind.armed&&!flow.mode&&!dateTarget&&!foldTarget&&!repeating&&editor.selectedIds.length<=1){
      const id=topic?.mapId??targetAt(p,touch),o=id&&editor.doc.objects[id];
      if(topic)taskLinks.arm(event,p,{id:topic.mapId,key:topic.topicId});
      else if(o&&o.kind==="shape")taskLinks.arm(event,p,{id:o.id,key:flowKey});
    }
  }

  function preparePictureTap(){
    if(plainTap&&!handle&&!flow.working&&!mind.armed&&!multiSelect&&!foldTarget&&!dateTarget){
      const photo=pictureHit(p);
      if(photo)nodeTap={id:event.pointerId,start:p,finish:()=>{
        if(generation===editor.generation&&editablePictureTarget(editor,photo)){
          pictureGrips.select(photo);placePictureGrips();
        }
      }};
    }
  }
}
function collectInkMotion(event:PointerEvent,source:"raw"|"move",bounds=canvas.getBoundingClientRect()){
  const batch=event.getCoalescedEvents?.()??[];
  const samples=(batch.length?batch:[event]).filter(sample=>sample.pointerId===event.pointerId&&
    !(event.pointerType==="mouse"&&(sample.buttons&4)!==0))
    .map(sample=>({at:local(sample,bounds),pressure:sample.pressure,timeStamp:sample.timeStamp}));
  applyInkActions(ink.move(event.pointerId,samples,source));
}
function onRawInkMotion(raw:Event){
  const event=raw as PointerEvent;
  if(event.pointerType==="mouse"&&(ink.panning||(event.buttons&4)!==0))return;
  if(ink.ownerId===event.pointerId&&!ink.erasing)collectInkMotion(event,"raw");
}
listen(canvas,"pointerenter",event=>{
  const point=local(event);
  if(event.pointerType!=="touch"&&!event.buttons){inkHover=point;paintInkCursor();}
  if(event.pointerType==="mouse"&&!event.buttons){hoverPoint=point;requestPointerFeedback();}
  rememberPastePointer(event,point);
});
listen(canvas,"pointermove",event=>{
  const bounds=canvas.getBoundingClientRect(),point=local(event,bounds);
  if(touchMenuPress?.id===event.pointerId&&Math.hypot(point.x-touchMenuPress.point.x,point.y-touchMenuPress.point.y)>=8)touchMenuPress=undefined;
  moveOnCanvas(event,point,bounds);
  if(!ink.drawing)inkHover=event.pointerType!=="touch"&&!event.buttons?point:undefined;
  paintInkCursor();
  rememberPastePointer(event,point);
});
function moveOnCanvas(event:PointerEvent,p:Point,bounds:DOMRect){
  if(moveCapturedPointer())return;
  hoverPoint=event.pointerType==="mouse"&&!event.buttons?p:undefined;
  if(paths.mode&&!editor.pointers.has(event.pointerId)){paths.move(event.pointerId,p,event.pointerType);invalidate();return;}
  if(textPointer?.id===event.pointerId){
    textPointer.current=p;
    if(placementDragged(textPointer.start,p))textPointer.moved=true;
  }
  if(moveItemPress())return;
  if(moveTopicPress())return;
  if(updatePointerPreview())return;
  updateCanvasHover();
  requestPointerFeedback();

  function moveCapturedPointer():boolean{
    if(summaries.move(event.pointerId,p))return true;
    if(taskLinks.move(event,p,start=>{
      pendingPreview=undefined;
      if(mind.pointer?.id===event.pointerId)mind.move(event.pointerId,start);
      else if(editor.pointers.has(event.pointerId))editor.move(event.pointerId,start,false,true);
      invalidate();
    }))return true;
    if(filesOnCanvas.move(event.pointerId,p))return true;
    if(rightPress){
      if(rightPress.id===event.pointerId){
        if(event.buttons&2)moveRightPan(rightPress,p);
        else endRightPan();
      }
      return true;
    }
    if(middleInkPan(event,"move",p))return true;
    if(ink.owns(event.pointerId)){collectInkMotion(event,"move",bounds);return true;}
    if(inkArmed||ink.drawing||event.pointerType==="pen"&&!editor.pointers.has(event.pointerId)&&!stickers.armed)return true;
    return false;
  }

  function moveItemPress():boolean{
    if(nodeTap?.id===event.pointerId){
      const moved=Math.hypot(p.x-nodeTap.start.x,p.y-nodeTap.start.y)>=(event.pointerType==="touch"?8:3);
      if(nodeTap.tier){
        const drag=nodeTap.tier;
        if(moved||drag.point){
          drag.point=screenToWorld(p,editor.camera);
          drag.to=tierDestination(drag.card,p,event);
          canvas.style.cursor=drag.to?"grabbing":"not-allowed";
          invalidate();
        }
        return true;
      }
      if(nodeTap.note){
        const note=nodeTap.note;
        if(moved||note.dragging){
          if(!note.dragging&&editor.selection!==note.item.id)editor.select(note.item.id);
          const to=noteDestination(note,p,event);
          if(!note.dragging||note.target!==to)invalidate();
          note.dragging=true;note.target=to;canvas.style.cursor=to?"grabbing":"not-allowed";
        }
        return true;
      }
      if(nodeTap.cells){
        if(moved||nodeTap.cells.dragging)extendCellSelection(nodeTap.cells,p,event.pointerId);
        return true;
      }
      if(nodeTap.fixed)return true;
      if(moved){const tap=nodeTap;nodeTap=undefined;tap.beginDrag?.();}
    }
    return false;
  }

  function moveTopicPress():boolean{
    if(mind.move(event.pointerId,p)){
      const press=mind.pointer;
      if(press?.timeline&&press.map){
        canvas.style.cursor=timelineCursor(press.map,press.timeline.drag.grip,true);
        requestPointerFeedback();
      }else{
        if(mind.drag)canvas.style.cursor="grabbing";
        invalidate();
      }
      return true;
    }
    return false;
  }

  function updatePointerPreview():boolean{
    const id=event.pointerId,snap=event.shiftKey,bypass=bypassAlignment(event);
    if(editor.previewsOnFrame(id)){
      if(viewportPaused)return true;
      if(!pendingPreview&&editor.repeatsPointerPreview(id,p,snap,bypass))return true;
      pendingPreview={id,point:p,snap,bypass};
      frameDebug?.meter.request();
      requestDisplay();
      return true;
    }
    editor.move(id,p,snap,bypass);
    if(editor.busy)return true;
    if(editor.readOnly){
      const action=attachmentActionAt(p);
      filesOnCanvas.hover(action?.id,action&&"hover" in action?action.hover:action?.run===previewProject?"preview":"download");
      canvas.style.cursor=action||fileScrollAt(p)?.track?"pointer":"grab";
      return true;
    }
    return false;
  }

  function updateCanvasHover(){
    if(!mind.armed&&!textArmed&&!stickers.armed&&!textOverlay.active&&editor.tool==="select"&&!space){
      const handle=boxHandleAt(p,event.pointerType==="touch",event.shiftKey,!event.altKey&&!event.ctrlKey&&!event.metaKey);
      updateFlowHover();
      function updateFlowHover(){
        if(!mind.active){
          const owner=handle&&editor.doc.objects[handle.id];
          if(handle&&!flow.pointer&&!(owner?.kind==="shape"&&isNodeBox(owner)))flow.clearHover();
          else flow.move(event.pointerId,p,event.pointerType==="touch",!!handle);
          if(!passiveFlow())invalidate();
        }
      }
      if(!flow.pointer){
        const canPoint=hoverPoint&&!flow.mode&&!flow.working&&!handle&&!event.shiftKey&&!event.altKey;
        const canEdit=canPoint&&!event.ctrlKey&&!event.metaKey;
        const link=canPoint&&noteLinkAt(p);
        const summaryHit=canEdit&&editor.doc.schemaVersion>=15?pickArea(p,false).hit:undefined;
        summaries.point(summaryHit?.group.id,summaryHit?.summary);
        const {tier,header,timerAction,chartPointer}=objectHover();
        const timeline=canEdit&&!link?timelineAt(p):undefined;
        const map=timeline&&getMap(editor,timeline.target.mapId);
        const {preview,action}=attachmentHover();
        updatePointerCursor();

        function objectHover(){
          const chart=canEdit?editor.doc.objects[targetAt(p)??""]:undefined;
          const tier=isTierCard(chart)&&tierEditable(chart)?tierHit(chart,screenToWorld(p,editor.camera)):undefined;
          const header=chart?.kind==="text"&&wireframeText(editor.doc,chart.id);
          const timerAction=chart?.kind==="timer"&&!editor.isLocked(chart.id)&&!editor.groupAt(chart.id)?
            timers?.hit(chart,screenToWorld(p,editor.camera)):undefined;
          const chartPointer=isChart(chart)&&!editor.isLocked(chart.id)&&!editor.groupAt(chart.id)?
            chartCursor(chartHit(chartFor(editor,chart),screenToWorld(p,editor.camera))):undefined;
          return {tier,header,timerAction,chartPointer};
        }

        function attachmentHover(){
          const preview=canEdit&&!link&&!timeline?calendarPreview(p):undefined;
          const action=canEdit&&!link&&!timeline&&!preview?attachmentActionAt(p):undefined;
          const project=action?.run===previewProject;
          filesOnCanvas.hover(action?.id,action&&"hover" in action?action.hover:project?"preview":"download");
          const hint=link?tr("单击复制链接 · Ctrl + 单击打开链接\n")+link:preview??(action&&"hint" in action?action.hint:action?(project?tr("只读预览"):tr("下载附件")):"");
          if(canvas.title!==hint)canvas.title=hint;
          return {preview,action};
        }

        function updatePointerCursor(){
          canvas.style.cursor=handle?handleCursor(handle):flow.mode||flow.overButton?"crosshair":link||canEdit&&fileScrollAt(p)?.track?"pointer":
            tier?tier.kind==="edit"?"grab":"pointer":timeline&&map?timelineFeedback.track(timeline,map,p,editor.camera):
            summaryHit?.summary?(summaryHit.summary.part==="title"?"grab":"pointer"):
            header&&!editor.anyLocked(header.ids)?"text":preview||action||timerAction!==undefined?"pointer":chartPointer??"default";
        }
      }
    }
  }
}
listen(canvas,"pointerleave",()=>{
  summaries.point();
  inkHover=undefined;paintInkCursor();
  taskLinks.calendarHover();
  filesOnCanvas.hover();
  hoverPoint=undefined;canvas.removeAttribute("title");paths.leave();flow.clearHover();
  if(paths.mode||!passiveFlow())invalidate();else requestPointerFeedback();
});
listen(canvas,"pointerup",event=>{
  if(pendingPreview?.id===event.pointerId)pendingPreview=undefined;
  const p=local(event);
  if(finishTaskOrSummary())return;
  const press=touchMenuPress?.id===event.pointerId?touchMenuPress:undefined;
  if(press)touchMenuPress=undefined;
  const held=press&&event.timeStamp-press.time>=500&&Math.hypot(p.x-press.point.x,p.y-press.point.y)<8;
  if(finishFilePress())return;
  const overCanvas=event.pointerType==="mouse"&&!event.buttons&&document.elementFromPoint(event.clientX,event.clientY)===canvas;
  restoreHover();
  if(finishNavigationOrDrawing())return;
  if(finishPlacement())return;
  if(finishLongPress())return;
  const tap=nodeTap?.id===event.pointerId?nodeTap:undefined;
  if(tap)nodeTap=undefined;
  const finishTap=tap&&Math.hypot(p.x-tap.start.x,p.y-tap.start.y)<(event.pointerType==="touch"?8:3)?tap.finish:undefined;
  if(tap&&!finishTap)tap.beginDrag?.();
  if(finishCellOrCardDrag())return;
  if(finishTopicPress())return;
  if(finishConnectorPress())return;
  editor.up(event.pointerId,p,hitCanvasMarquee,event.shiftKey,bypassAlignment(event));
  completeTap();

  function finishTaskOrSummary():boolean{
    if(summaries.up(event,p))return true;
    if(taskLinks.release(event,p,()=>{
      nodeTap=undefined;touchMenuPress=undefined;
      if(mind.pointer?.id===event.pointerId)mind.cancelPointer();
      editor.pointerCancelled(event.pointerId);refreshMind();invalidate();
    }))return true;
    return false;
  }

  function finishFilePress():boolean{
    if(filesOnCanvas.move(event.pointerId,p)){filesOnCanvas.drag=undefined;if(!held)return true;}
    return false;
  }

  function restoreHover(){
    if(overCanvas||event.pointerType==="pen"&&!event.buttons&&document.elementFromPoint(event.clientX,event.clientY)===canvas)inkHover=p;
    paintInkCursor();
    if(overCanvas){
      hoverPoint=p;placement.track(p);requestPointerFeedback();
    }
  }

  function finishNavigationOrDrawing():boolean{
    if(rightPress?.id===event.pointerId){
      const press=rightPress;
      if(event.button===2)moveRightPan(press,p);
      endRightPan();
      if(press.lastPanPoint&&overCanvas)paintPlacement();
      if(event.button===2&&!press.lastPanPoint&&overCanvas)openCanvasContextMenu(p,{x:event.clientX,y:event.clientY});
      return true;
    }
    if(middleInkPan(event,"up",p))return true;
    if(ink.owns(event.pointerId)){applyInkActions(ink.up(event.pointerId,p,event.timeStamp));return true;}
    if(inkArmed||ink.drawing||event.pointerType==="pen"&&!editor.pointers.has(event.pointerId)&&!stickers.armed)return true;
    if(paths.mode){
      if(editor.pointers.has(event.pointerId))editor.up(event.pointerId,p);
      else paths.up(event.pointerId,p);
      refreshPath();return true;
    }
    return false;
  }

  function finishPlacement():boolean{
    if(textArmed||stickers.armed){
      if(editor.busy){editor.up(event.pointerId,p);return true;}
      const pending=textPointer;
      if(pending?.id!==event.pointerId)return true;
      textPointer=undefined;
      if(stickers.armed){
        if(event.button===0&&document.elementFromPoint(event.clientX,event.clientY)===canvas)stickers.place(stickers.armed,p);
        else stickers.hidePreview();
        return true;
      }
      const dragTool=resizablePlacement();
      if(dragTool){
        if(!reopening&&event.button===0&&document.elementFromPoint(event.clientX,event.clientY)===canvas){
          const dragged=pending.moved||placementDragged(pending.start,p);
          const box=placementBox(dragTool,p,editor.camera,dragged?pending.start:undefined,editor.activeGrid);
          if(dragTool==="gantt"||dragTool==="task-gantt")placeGantt(box,dragged,dragTool==="task-gantt");
          else if(dragTool==="calendar")placeCalendar(box);
          else if(dragTool==="tier")placeTier(box);
          else if(dragTool==="todo")placeTodo(box);
          else if(dragTool==="timer")placeTimer(box);
          else if(sectionArmed)placeSection(box);
          else placeCard("sticky",box.at,placement.color,box);
        }else paintPlacement();
        return true;
      }
      finishClickPlacement(pending);
      return true;
      function finishClickPlacement(pending:NonNullable<typeof textPointer>){
        if(!pending.moved&&p.x>=0&&p.y>=0&&p.x<width&&p.y<height&&!placementDragged(pending.start,p)){
          if(tableTool==="table"){
            if(reopening)return;
            const table=createTable(placementBox("table",p,editor.camera,undefined,editor.activeGrid).at);
            const style=editor.creationStyles.table;
            activateSelectionTool();
            editor.commitEdit({label:"插入表格",patches:[{op:"putObject",value:style?{...table,style}:table}]},editor.generation,[table.id]);
            canvas.focus({preventScroll:true});return;
          }
          if(cardArmed)placeCard(cardArmed,screenToWorld(p,editor.camera));
        }else if(overCanvas)paintPlacement();
      }
    }
    return false;
  }

  function finishLongPress():boolean{
    if(held&&document.elementFromPoint(event.clientX,event.clientY)===canvas){
      // End the press without also opening an editor, following a link or creating a line.
      cancelPointer(event);
      const client={x:event.clientX,y:event.clientY},generation=editor.generation,selection=editor.selectedIds;
      requestAnimationFrame(()=>{
        if(!lifetime.signal.aborted&&!viewportPaused&&!lockControlsBusy()&&editor.generation===generation&&editor.selectedIds===selection)
          openCanvasContextMenu(p,client,true);
      });
      return true;
    }
    return false;
  }

  function finishCellOrCardDrag():boolean{
    if(tap?.cells&&(tap.cells.dragging||!finishTap)){
      extendCellSelection(tap.cells,p,event.pointerId);updateChrome();invalidate();return true;
    }
    if(tap?.fixed&&!tap.note&&!finishTap){
      editor.pointerCancelled(event.pointerId);updateChrome();invalidate();return true;
    }
    if(tap?.tier&&(!finishTap||tap.tier.point)){
      const {card,from}=tap.tier,to=tierDestination(card,p,event);
      const held=editor.pointers.has(event.pointerId);
      editor.pointerCancelled(event.pointerId);
      if(held&&to&&!editor.busy){
        const next=withRanking(card,moveTierItem(card.content.ranking,from,to));
        if(next!==card)editor.commitEdit({label:tr("移动排行项目"),patches:[{op:"putObject",value:next}]},editor.generation,[card.id]);
      }
      updateChrome();invalidate();return true;
    }
    if(tap?.note&&(!finishTap||tap.note.dragging)){
      const {item,day,index}=tap.note,to=noteDestination(tap.note,p,event);
      const held=editor.pointers.has(event.pointerId);
      editor.pointerCancelled(event.pointerId);
      if(held&&to&&!editor.busy&&!reopening){
        editor.select(item.id);dayEditor.guardTap(event);
        if(tap.note.key)taskLinks.inspector.move({id:item.id,key:tap.note.key},to);else dayEditor.drop(item,day,index,to);
      }
      updateChrome();invalidate();return true;
    }
    return false;
  }

  function finishTopicPress():boolean{
    if(mind.pointer?.id===event.pointerId&&(mind.pointer.timeline||mind.drag)){
      canvas.style.cursor="default";
      if(document.elementFromPoint(event.clientX,event.clientY)!==canvas){mind.cancelPointer(true);refreshMind();return true;}
    }
    if(mind.pointer?.id===event.pointerId&&(p.x<0||p.y<0||p.x>=width||p.y>=height)){
      mind.cancelPointer(true);refreshMind();return true;
    }
    if(mind.up(event.pointerId,p)){if(mind.active&&flow.mode==="connect")setFlowMode();refreshMind();finishTap?.(event);return true;}
    return false;
  }

  function finishConnectorPress():boolean{
    const linkAction=flow.pointer?.id===event.pointerId?flow.pointer.action.kind:undefined;
    if((linkAction==="new"||linkAction==="rebind")&&document.elementFromPoint(event.clientX,event.clientY)!==canvas){
      // Pointer capture routes the release here even when a control covers the canvas.
      flow.cancel();updateChrome();invalidate();return true;
    }
    const placingShape=lite()&&linkAction==="shape"&&!isBasicShape(flow.shapeTool)?editor.doc:undefined;
    if(flow.up(event.pointerId,p)){
      if(placingShape&&editor.selection&&!placingShape.objects[editor.selection]){
        const placed=editor.doc.objects[editor.selection];
        if(placed?.kind==="shape")startFlowLabel(placed);
      }
      const drop=flow.drop;
      if(drop)openDropMenu(drop);
      updateChrome();invalidate();return true;
    }
    return false;
  }

  function completeTap(){
    if(!finishTap)return;
    const beforeTap=editor.camera;
    finishTap(event);
    const card=textOverlay.card;
    if(event.pointerType==="mouse"&&card&&(editor.camera!==beforeTap||card.item.content.kind==="markdown")){
      // Revealing the paper can put a toolbar or the source switch under the second click.
      listen(window,"pointerdown",next=>{
        if(textOverlay.card!==card||next.pointerType!=="mouse"||next.button!==0||next.timeStamp-event.timeStamp>500||
          Math.hypot(next.clientX-event.clientX,next.clientY-event.clientY)>4||!(next.target instanceof Element))return;
        if(card.frame.contains(next.target)&&!next.target.closest("button"))return;
        next.preventDefault();next.stopPropagation();
        card.frame.setPointerCapture(next.pointerId);
      },{capture:true,once:true});
    }
  }
});
const cancelPointer=(event:PointerEvent)=>{
  summaries.cancelPointer(event.pointerId);
  if(propertyPress?.id===event.pointerId)endPropertyPress();
  taskLinks.cancel();
  if(filesOnCanvas.drag?.id===event.pointerId){filesOnCanvas.drag=undefined;return;}
  if(touchMenuPress?.id===event.pointerId)touchMenuPress=undefined;
  if(pendingPreview?.id===event.pointerId)pendingPreview=undefined;
  if(event.type==="pointercancel"){inkHover=undefined;paintInkCursor();hoverPoint=undefined;placement.track();stickers.hidePreview();requestPointerFeedback();}
  if(rightPress?.id===event.pointerId){endRightPan();return;}
  if(paths.pointer?.id===event.pointerId){paths.cancelPointer();refreshPath();return;}
  if(ink.owns(event.pointerId)){applyInkActions(ink.cancel(event.pointerId));return;}
  if(textPointer?.id===event.pointerId){textPointer=undefined;invalidate();}
  if(nodeTap?.id===event.pointerId){if(nodeTap.tier?.point)invalidate();nodeTap=undefined;}
  if(mind.pointer?.id===event.pointerId){mind.cancelPointer();refreshMind();}
  if(flow.pointer?.id===event.pointerId){flow.cancelPointer();updateChrome();invalidate();}
  editor.pointerCancelled(event.pointerId);
};
listen(canvas,"pointercancel",cancelPointer);
listen(canvas,"lostpointercapture",cancelPointer);
function suppressMiddleDefault(event:MouseEvent){if((inkArmed||ink.drawing)&&event.button===1)event.preventDefault();}
listen(canvas,"mousedown",suppressMiddleDefault);
listen(canvas,"auxclick",suppressMiddleDefault);
listen(canvas,"dblclick",event=>{
  if(ignoreDoubleClick())return;
  const b=canvas.getBoundingClientRect();
  const point={x:event.clientX-b.left,y:event.clientY-b.top};
  if(repeatBadgeTap(point,event.timeStamp)){event.preventDefault();return;}
  const {outside,hit}=pickArea(point,false);
  if(openSummaryOrHandle())return;
  const member=hit?.group.id;
  if(openMember())return;
  if(openImageOrTopic())return;
  const item=editor.doc.objects[member??""];
  if(openNoteLink())return;
  if(openTimerOrAttachment())return;
  if(openCalendarDay())return;
  editHitObject();

  function ignoreDoubleClick():boolean{
    if(editor.readOnly)return true;
    if(stickers.armed)return true;
    if(penCanvasPress||paths.mode||inkArmed||ink.drawing||multiSelect||editor.busy)return true;
    if(timelineDialog.open||textOverlay.active||textArmed||mind.armed||(flow.mode&&flow.mode!=="connect")||flow.working||editor.tool==="hand")return true;
    return false;
  }

  function openSummaryOrHandle():boolean{
    if(summaries.picking||hit?.summary){
      event.preventDefault();
      if(!summaries.picking&&hit?.summary?.part==="title")summaries.rename();
      return true;
    }
    if(outside){event.preventDefault();return true;}
    const handle=boxHandleAt(point);
    if(handle){
      event.preventDefault();
      const item=editor.doc.objects[handle.id];
      if("corner" in handle&&!handle.groupBox&&isCard(item))startCard(item,point);
      return true;
    }
    return false;
  }

  function openMember():boolean{
    if(!flow.mode&&!space&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){
      const header=wireframeAt(point);
      if(header){event.preventDefault();startWireframeField(header.bar,header.field);return true;}
    }
    if(member&&editor.groupAt(member)){
      event.preventDefault();
      if(groupPreferences.value.doubleClick==="direct")editor.selectDirect(member);
      else invokeGroup("enter",member);
      return true;
    }
    return false;
  }

  function openImageOrTopic():boolean{
    const imageHit=pictureHit(point);
    if(imageHit){event.preventDefault();viewNodeOriginal(nodePicture(imageHit)?.assetId);return true;}
    const topic=mind.at(point);
    if(topic){
      if(obsidian&&(event.ctrlKey||event.metaKey)){
        const text=getMap(editor,topic.mapId)?.topics[topic.topicId]?.text;
        const link=text&&obsidian.inlineTarget(text);
        if(link){event.preventDefault();obsidian.follow(link);return true;}
      }
      event.preventDefault();
      enterMind(topic);requestTopic();
      return true;
    }
    return false;
  }

  function openNoteLink():boolean{
    // A modifier click already followed the exact link on pointerup.
    if(obsidian&&item&&(event.ctrlKey||event.metaKey)&&noteLinkAt(point,item.id,true)){
      event.preventDefault();return true;
    }
    if(obsidian&&!event.shiftKey&&item){
      const label="label" in item?item.label:item.kind==="text"?item.text:"";
      const link=(isCard(item)&&obsidian.noteTarget(label))||
        ((event.ctrlKey||event.metaKey)&&obsidian.inlineTarget(label));
      if(link){event.preventDefault();obsidian.follow(link);return true;}
    }
    if(item&&(event.ctrlKey||event.metaKey)&&noteLinkAt(point,item.id)){event.preventDefault();return true;}
    return false;
  }

  function openTimerOrAttachment():boolean{
    if(item?.kind==="timer"&&!flow.mode&&!space&&!editor.isLocked(item.id)){
      event.preventDefault();
      const world=screenToWorld(point,editor.camera),action=timers?.hit(item,world);
      if(timerHeading(item,world)&&(action===undefined||action===item.mode))timers?.activate(item,"rename");
      else if(item.mode==="countdown"&&action===undefined)timers?.activate(item,"edit");
      return true;
    }
    if(isWeb(item)&&!flow.mode&&!space&&!editor.isLocked(item.id)){
      event.preventDefault();webPages.show(item,"play");return true;
    }
    if(item?.kind==="attachment"&&previewFormat(item.name)==="mgcanvas"&&!overAttachmentDownload(item,point)&&!flow.mode&&!space){
      event.preventDefault();previewProject(item.id);return true;
    }
    return false;
  }

  function openCalendarDay():boolean{
    if(item?.kind==="calendar"&&!editor.groupAt(item.id)&&!editor.isLocked(item.id)&&!flow.mode&&!space&&
      !event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){
      const world=screenToWorld(point,editor.camera),day=calendarHit(item,world)?.day;
      if(day&&calendarDayView(item,day,world,editor.camera.zoom)==="write"){
        event.preventDefault();dayEditor.open(item,day,"quick");
      }
      return true;
    }
    return false;
  }

  function editHitObject(){
    if(item?.kind==="table"){
      const at=cellAt(item,screenToWorld(point,editor.camera));
      if(at&&!editor.isLocked(item.id)){event.preventDefault();editor.select(item.id);tables.startEdit(at);}
    }else if(item?.kind==="text"){event.preventDefault();startText(item);}
    else if(item?.kind==="section"){event.preventDefault();editSection(item);}
    else if(item?.kind==="shape"){event.preventDefault();startFlowLabel(item,point);}
    else if(item?.kind==="image"){event.preventDefault();viewNodeOriginal(item.assetId);}
    else if(!flow.working&&flow.addWaypointAt({x:event.clientX-b.left,y:event.clientY-b.top}))event.preventDefault();
    else if(!item&&editor.tool==="select"&&!flow.mode&&!space&&!reopening&&!downstream.scope&&
      event.button===0&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){
      event.preventDefault();
      if(editor.editingGroup){invokeGroup("leave");return;}
      placeCard("sticky",screenToWorld(point,editor.camera),creation.doubleClick==="text"?"transparent":undefined);
    }
  }
});
const arrangeMenu=required("arrange-menu");
const arrangeSubmenu=required("arrange-submenu");
let arrangeSource:HTMLElement|undefined;
let arrangePoint:Point|undefined;
let arrangeSubmenuTrigger:HTMLButtonElement|undefined;
let lastQuick:HTMLButtonElement|undefined;
let menuHover:HTMLButtonElement|undefined,menuHoverTimer:number|undefined;
function cancelMenuHover(){
  window.clearTimeout(menuHoverTimer);
  menuHover=undefined;
}
cleanups.push(cancelMenuHover);
let canvasMenuWorld:Point|undefined;
function dismissArrange(focus=false,preset?:DropNode){
  summaries.preview(false);
  if(arrangeMenu.hidden)return;
  dismissArrangeSubmenu();
  const drop=menuDrop;menuDrop=undefined;
  const source=arrangeSource;arrangeSource=undefined;
  present(()=>{
    ui.patch("arrange-menu",{hidden:true,"data-connection-drop":undefined});ui.menu.set([]);
  });
  arrangePoint=undefined;canvasMenuWorld=undefined;lastQuick=undefined;
  downstream.cancel();
  invalidate();
  if(drop&&flow.drop===drop){
    if(!flow.finishDrop(drop,preset)){savedHint=tr("无法在此处创建连线。");updateChrome();invalidate();}
  }
  if(focus){
    if(source&&outlineEditor.root.contains(source)){
      source.focus({preventScroll:true});return;
    }
    const id=source?.dataset.id;
    if(id&&!layerRows.has(id)&&withinLayerPage(id))updateLayers();
    (id?layerElement(id)??canvas:canvas).focus({preventScroll:true});
  }
}
function placeArrange(){
  if(arrangeMenu.hidden)return;
  let point=arrangePoint;
  if(menuDrop){
    if(menuDrop!==flow.drop){dismissArrange(arrangeMenu.contains(document.activeElement));return;}
    const screen=worldToScreen(menuDrop.point,editor.camera),canvasRect=canvas.getBoundingClientRect();
    point={x:canvasRect.left+screen.x,y:canvasRect.top+screen.y};
  }
  if(!point)return;
  const visual=window.visualViewport;
  const left=visual?.offsetLeft??0,top=visual?.offsetTop??0;
  const w=visual?.width??window.innerWidth,h=visual?.height??window.innerHeight;
  for(const menu of [arrangeMenu,arrangeSubmenu])menu.style.maxWidth=phoneView?.matches?"":Math.max(0,w-16)+"px";
  arrangeMenu.style.maxHeight=Math.max(0,h-16)+"px";
  const rect=arrangeMenu.getBoundingClientRect(),width=Math.min(rect.width,w-16),height=Math.min(rect.height,h-16);
  let {x,y}=point;
  if(menuDrop){
    x+=x+width+16<=left+w?8:-width-8;
    y+=y+height+16<=top+h?8:-height-8;
  }
  arrangeMenu.style.left=Math.max(left+8,Math.min(left+w-width-8,x))+"px";
  arrangeMenu.style.top=Math.max(top+8,Math.min(top+h-height-8,y))+"px";
  placeArrangeSubmenu();
  // Fixed hints stay outside the scrollable menu, clear of the first command.
  const menu=arrangeMenu.getBoundingClientRect();
  const inset=Math.min(128,w/2);
  arrangeMenu.style.setProperty("--hint-left",Math.max(left+inset,Math.min(left+w-inset,menu.left+menu.width/2))+"px");
  arrangeMenu.style.setProperty("--hint-top",(menu.top>=top+36?menu.top-4:Math.min(top+h-4,menu.bottom+32))+"px");
}
function placeArrangeSubmenu(){
  const trigger=arrangeSubmenuTrigger;if(!trigger)return;
  const visual=window.visualViewport,left=visual?.offsetLeft??0,top=visual?.offsetTop??0;
  const right=left+(visual?.width??window.innerWidth),bottom=top+(visual?.height??window.innerHeight);
  let menu=arrangeMenu.getBoundingClientRect();
  const gap=3,margin=8,width=arrangeSubmenu.getBoundingClientRect().width;
  const compact=Boolean(phoneView?.matches||menu.width+width+gap>right-left-2*margin);
  arrangeMenu.toggleAttribute("data-submenu-replaced",compact);
  arrangeSubmenu.toggleAttribute("data-compact",compact);
  arrangeSubmenu.style.maxHeight=Math.max(0,bottom-top-2*margin)+"px";
  if(!compact&&menu.right+gap+width>right-margin&&menu.left-gap-width<left+margin){
    const toRight=right-menu.right>=menu.left-left;
    arrangeMenu.style.left=(toRight?right-margin-menu.width-gap-width:left+margin+width+gap)+"px";
    menu=arrangeMenu.getBoundingClientRect();
  }
  const x=menu.right+gap+width<=right-margin?menu.right+gap:menu.left-width-gap;
  const y=compact?menu.top:trigger.getBoundingClientRect().top-7;
  arrangeSubmenu.style.left=Math.max(left+margin,compact?menu.left:x)+"px";
  arrangeSubmenu.style.top=Math.max(top+margin,Math.min(bottom-margin-arrangeSubmenu.offsetHeight,y))+"px";
}
function dismissArrangeSubmenu(focus=false){
  cancelMenuHover();
  const trigger=arrangeSubmenuTrigger;if(!trigger)return;
  arrangeSubmenuTrigger=undefined;
  trigger.setAttribute("aria-expanded","false");
  arrangeMenu.removeAttribute("data-submenu-replaced");
  present(()=>{
    ui.patch("arrange-submenu",{hidden:true});ui.submenu.set([]);
  });
  if(focus){placeArrange();trigger.focus({preventScroll:true});}
}
function openArrangeSubmenu(trigger:HTMLButtonElement,item:MenuEntry,hover=false){
  cancelMenuHover();
  if(arrangeSubmenuTrigger===trigger){if(!hover)focusArrange(arrangeSubmenu);return;}
  dismissArrangeSubmenu();
  arrangeSubmenuTrigger=trigger;
  trigger.setAttribute("aria-expanded","true");
  present(()=>{
    ui.submenu.set([{key:"submenu-return",label:tr("返回"),pageTitle:item.label,run:()=>dismissArrangeSubmenu(true)},...item.children!]);
    ui.patch("arrange-submenu",{hidden:false,"aria-label":item.label});
  });
  arrangeSubmenu.scrollTop=0;
  placeArrangeSubmenu();
  if(!hover)focusArrange(arrangeSubmenu);
}
// Use actual mouse movement, not pointerenter: a newly opened menu can be under
// a stationary pointer. Crossing diagonally into the submenu cancels the switch.
listen(arrangeMenu,"pointermove",event=>{
  if(event.pointerType!=="mouse"||event.buttons||phoneView?.matches)return;
  const trigger=event.target instanceof Element?event.target.closest("button"):null;
  if(!trigger||trigger.disabled||trigger===arrangeSubmenuTrigger){cancelMenuHover();return;}
  if(trigger===menuHover)return;
  cancelMenuHover();
  const item=ui.menu.read().find(row=>row.key===trigger.dataset.menuKey);
  if(!item?.children&&!arrangeSubmenuTrigger)return;
  menuHover=trigger;
  menuHoverTimer=window.setTimeout(()=>{
    if(menuHover!==trigger||!trigger.matches(":hover"))return;
    const rect=arrangeMenu.getBoundingClientRect(),visual=window.visualViewport,left=visual?.offsetLeft??0;
    // Never move the parent under the mouse or replace it with a compact page on hover.
    if(Math.max(rect.left-left,left+(visual?.width??innerWidth)-rect.right)<rect.width+11)return;
    trigger.focus({preventScroll:true});
    if(item?.children)openArrangeSubmenu(trigger,item,true);
    else dismissArrangeSubmenu();
  },180);
});
listen(arrangeMenu,"pointerleave",cancelMenuHover);
listen(arrangeMenu,"pointerdown",cancelMenuHover);
function advancedSelection(ids:readonly Id[]=editor.selectedIds){
  return ids.some(id=>editor.doc.objects[id]&&professionalObject(editor.doc.objects[id]));
}
function showArrange(source:HTMLElement,items:MenuEntry[],label:string,client?:Point){
  if(webJoin)items=webGuestMenu(items);
  if(!items.length)return;
  if(lite()){
    const advanced=advancedSelection();
    items=liteMenu(items,advanced);
    if(!webJoin&&advanced&&items.length)items.push({key:"switch-mode",label:tr("切换到专业模式编辑"),
      run:()=>{dismissArrange();switchWorkspaceMode();}});
    if(!items.length)return;
  }
  dismissArrangeSubmenu();
  arrangeSource=source;arrangePoint=client;lastQuick=undefined;
  present(()=>{
    ui.menu.set(items.map(item=>item.children?{...item,run:()=>{
      const trigger=arrangeMenu.querySelector<HTMLButtonElement>(`[data-menu-key="${CSS.escape(item.key)}"]`);
      if(trigger)openArrangeSubmenu(trigger,item);
    }}:item));
    ui.patch("arrange-menu",{hidden:false,"aria-label":label,"data-connection-drop":menuDrop?"true":undefined});
  });
  arrangeMenu.scrollTop=0;
  placeArrange();
  invalidate();
  focusArrange(arrangeMenu);
}
function arrangeItems(commands:readonly ArrangeMenuCommand[]):MenuEntry[]{
  const {doc,generation,selectedIds}=editor;
  return commands.map(([command,label])=>({key:command,arrange:command,label,shortcut:shortcutLabel(command),disabled:!canArrange(editor,command),
    run:()=>{
      dismissArrange(true);
      if((!desktop||!localSelection())&&!lockControlsBusy()&&!textOverlay.active&&editor.generation===generation&&editor.doc===doc&&editor.selectedIds===selectedIds)
        arrangeSelection(editor,command);
    }}));
}
function openOutlineMenu(source:HTMLElement,ref:TopicRef,kind:"row"|"more"|"markdown",point?:Point){
  const map=getMap(editor,ref.mapId),generation=editor.generation;
  if(!map||!outlineEditor.shows(map)||lockControlsBusy()||textOverlay.active)return;
  const bounds=source.getBoundingClientRect();
  const run=(action:()=>void)=>()=>{
    dismissArrange(true);
    if(editor.generation===generation&&outlineEditor.shows(map))action();
  };
  dismissArrange();
  const topic=map.topics[ref.topicId],locked=editor.isLocked(map.id),root=topic.id===map.rootId;
  const body=ui.mindOutline.read()!.body!,batch=(body.selected?.size??0)>1;
  const protectedRoot=root||body.selected?.has(map.rootId),expanded=body.rows[body.position+1]?.parent===topic.id;
  const anchor=point??{x:bounds.left,y:bounds.bottom+4};
  const markdown=menuGroups([
    {key:"outline-copy-map",label:tr("复制整张脑图为 Markdown"),run:run(()=>void copyAsMarkdown(map.id))},
    {key:"outline-copy-branch",label:tr("复制此分支为 Markdown"),hidden:root,run:run(()=>void copyAsMarkdown(map.id,ref.topicId))},
  ],[{key:"outline-convert",label:tr("转换为 Markdown 文档"),hidden:locked,run:run(()=>convertMarkdownObject(map.id,"markdown"))}]);
  if(kind==="markdown"&&!batch){showArrange(source,markdown,tr("大纲 Markdown 操作"),anchor);return;}
  const {order,history}=outlineOrderCommands();
  const items=selectionMenu({
    copy:{key:"outline-copy",label:batch?tr("复制所选分支"):tr("复制分支"),shortcut:shortcutLabel("copy"),run:run(()=>void outlineEditor.clipboard("copy"))},
    cut:{key:"outline-cut",label:batch?tr("剪切所选分支"):tr("剪切分支"),disabled:locked||protectedRoot,shortcut:shortcutLabel("cut"),run:run(()=>void outlineEditor.clipboard("cut"))},
    paste:{key:"outline-paste",label:tr("粘贴为子主题"),disabled:locked||batch,shortcut:shortcutLabel("paste"),run:run(()=>void outlineEditor.clipboard("paste"))},
    output:batch?undefined:menuBranch("outline-markdown","Markdown",markdown),
    structure:[order,history],
    actions:[
      ...(!batch&&!locked?[
        {key:"outline-child",label:tr("新增子主题"),shortcut:shortcutLabel("mind-child"),run:run(()=>outlineEditor.edit(topic.id,"child"))},
        {key:"outline-sibling",label:tr("新增同级主题"),hidden:root,shortcut:shortcutLabel("mind-sibling"),run:run(()=>outlineEditor.edit(topic.id,"sibling"))},
      ]:[]),
      {key:"outline-multi",label:body.multi||batch?tr("结束多选"):tr("多选主题"),run:run(()=>outlineEditor.toggleMulti())},
      ...(!batch?[
        !locked||topic.note?noteMenuItem({objectId:ref.mapId,topicId:topic.id},topic.note):undefined,
        {key:"outline-fold",label:expanded?tr("折叠分支"):tr("展开分支"),hidden:!topic.childIds.length,run:run(()=>outlineEditor.fold(topic.id))},
        {key:"outline-focus",label:tr("聚焦分支"),hidden:!topic.childIds.length||root||body.branch===topic.id,run:run(()=>outlineEditor.focusBranch(topic.id))},
        {key:"outline-locate",label:tr("定位到脑图"),run:run(()=>outlineEditor.close(true))},
      ]:[]),
    ],
    remove:locked||protectedRoot?undefined:{key:"outline-delete",label:batch?tr("删除所选分支"):tr("删除分支"),shortcut:shortcutLabel("delete"),run:run(()=>outlineEditor.remove())},
  });
  showArrange(source,items,tr("大纲主题操作"),anchor);

  function outlineOrderCommands(){
    const order=locked||protectedRoot||body.unfinished?undefined:menuBranch("outline-order",tr("调整层级与顺序"),([
      ["up",tr("上移"),"mind-up"],["down",tr("下移"),"mind-down"],
      ["indent",tr("降级为子主题"),"outline-indent"],["outdent",tr("提升一级"),"outline-outdent"]
    ] as const).map(([order,label,shortcut])=>({key:"outline-"+order,label,shortcut:shortcutLabel(shortcut),
      disabled:!outlineEditor.destination(order),run:run(()=>outlineEditor.order(order))})));
    const history=kind==="more"&&!desktop?menuBranch("outline-history",tr("撤销与重做"),[
      {key:"outline-undo",label:tr("撤销"),disabled:!body.canUndo,run:run(()=>outlineEditor.history(false))},
      {key:"outline-redo",label:tr("重做"),disabled:!body.canRedo,run:run(()=>outlineEditor.history(true))},
    ]):undefined;
    return {order,history};
  }
}
function openDropMenu(drop:ConnectionDrop){
  dismissArrange();menuDrop=drop;
  const choices=[["process",tr("流程步骤")],["decision",tr("判断／选择")],["free",tr("仅保留连线")]] as const;
  showArrange(canvas,choices.map(([choice,label])=>({key:choice,label,dropNode:choice,
    run:()=>{if(menuDrop===drop)dismissArrange(true,choice==="free"?undefined:choice);}})),tr("在连线终点创建节点"));
}
function copySelectionItem(label:string):MenuEntry{
  const {generation,selectedIds,selectedTopics}=editor;
  return {key:"copy-selection",label,shortcut:shortcutLabel("copy"),run:()=>{
    dismissArrange(true);
    if(generation===editor.generation&&selectedIds===editor.selectedIds&&selectedTopics===editor.selectedTopics&&canvasClipboardReady())
      void copyCanvasSelection();
  }};
}
let setWorkbenchLanguage:typeof import("./i18n.ts").applyLanguage|undefined;
function readyForWidgets(){
  return !editor.readOnly&&!multiSelect&&!space&&!inkArmed&&!textArmed&&!stickers.armed&&!mind.armed&&!paths.mode&&!flow.mode&&!tableTool&&!sectionArmed&&
    !textOverlay.active&&!outlineEditor.active&&editor.tool==="select"&&!lockControlsBusy();
}
// Share the lazy UI bundle and styles without opening the programming workbench.
async function mountTodoLayer(){
  const {mountTodos,applyLanguage}=await import("./interaction-workbench.ts");
  if(lifetime.signal.aborted)return;
  setWorkbenchLanguage=applyLanguage;
  applyLanguage(language());
  todos=mountTodos({editor,canvas,signal:lifetime.signal,ready:readyForWidgets,
    covered:id=>interactionMask?.has(id)??false,
    componentMenu:(id,client)=>openArrange(id,client,canvas),
    nativeFaces:ids=>{
      if(ids.size===todoFaces.size&&Array.from(ids).every(id=>todoFaces.has(id)))return;
      todoFaces=ids;priorPaint=undefined;invalidate();
    }
  });
  // The mounted surface now follows the session, including document replacements.
  stopTodoProbe();
  todoDocument=undefined;
  return todos;
}
function loadTodos(){
  if(loadingTodos)return loadingTodos;
  return loadingTodos=mountTodoLayer().catch(error=>{
    loadingTodos=undefined;
    if(!lifetime.signal.aborted)clipboardStatus(tr("未能加载组件 · ")+error.message,true);
    return undefined;
  });
}
function openInteractions(palette=false,kind?:import("./interaction-ui.ts").Request["kind"],target?:string){
  if(desktopEncrypted||securityBusy){
    if(palette||kind&&kind!=="restore")showCanvasNotice(tr("加密画板已限制共享、脚本和外部工具访问。"));
    return;
  }
  const authoring=palette||kind==="automation"||kind==="components"||kind==="restore"||kind==="gantt-settings";
  if(lite()&&authoring)return;
  if(kind==="automation"&&!editor.programmingEnabled)return;
  const generation=editor.generation,signal=componentLifetime.signal;
  void import("./interaction-workbench.ts").then(({openWorkbench,applyLanguage})=>{
    if(signal.aborted||lifetime.signal.aborted||generation!==editor.generation||palette&&lockControlsBusy()||lite()&&authoring)return;
    if(kind==="restore"&&(!componentDock.pinned||panelUI?.hidden("components")))return;
    if(!setWorkbenchLanguage){
      setWorkbenchLanguage=applyLanguage;
      setWorkbenchLanguage(language());
    }
    if(palette){stickers.dismiss();activateSelectionTool();}
    readRuntime=openWorkbench({editor,canvas,tables,ui,desktop,sharing:__DESKTOP_SHARING__,showGantt:openBoardGantt,
      webGuest:ui.webGuest,workspaceMode:ui.mode,
      ready:readyForWidgets,
      nativeFaces:ids=>{
        if(ids.size===nativeFaces.size&&Array.from(ids).every(id=>nativeFaces.has(id)))return;
        nativeFaces=ids;
        if(scriptedFrame)presentScriptedFrame(scriptedFrame);
        priorPaint=undefined;invalidate();
      },
      animation:presentScriptedFrame,
      reserveDrawer,componentDock,prepareComponentDrag:activateSelectionTool,componentVault:()=>vault,placeWeb,web:webPages,
      drawPrototype(entry,first){
        if(lite()||!editor.programmingEnabled||lockControlsBusy()||textOverlay.active)return;
        if(entry.mode==="polygon")beginPathMode(undefined,{first});
        else setFlowMode(entry.mode,entry);
        canvas.focus({preventScroll:true});
      },
      componentBitmap:(image,owner)=>animations.frame(owner,image)??imageCache.get(image),
      covered:id=>interactionMask?.has(id)??false,
      async sampleFrames(args,signal){
        const {doc,hiddenIds,lockRevision,visibilityRevision}=editor;
        const check=()=>{
          if(signal.aborted||lifetime.signal.aborted)throw new Error(tr("已取消预览"));
          if(doc!==editor.doc||lockRevision!==editor.lockRevision||visibilityRevision!==editor.visibilityRevision)
            throw new Error(tr("画板内容已变化，请重新生成预览"));
        };
        const {png,metadata}=await renderAppSheet(doc,id=>vault.get(id),args,{signal,check,hidden:hiddenIds,theme:interfaceTheme,
          available:id=>!editor.isLocked(id)&&!editor.isHidden(id)});
        const title=exportFileStem(currentBoardTitle())+"-画面预览",key="sheet:"+performance.now();
        return {png,metadata,async save(){
          check();
          if(choosingDesktopFile||importsBusy())throw new Error(tr("请稍候再保存"));
          choosingDesktopFile=true;
          try{
            if(!windows)return await boardDownloads.download(doc,key,"image/png",title+".png",()=>png);
            const bytes=new Uint8Array(await png.arrayBuffer());
            check();
            return await exportToDisk(bytes,"png",title);
          }finally{
            choosingDesktopFile=false;
            if(!lifetime.signal.aborted)updateStatus();
          }
        }};
      },
      async copyPackage(doc){
        const fragment=captureClipboard(doc,doc.order,vault);
        if(!fragment)throw new Error(tr("组件没有可复制的成员"));
        await writeCanvasClipboard(canvasClipboardContents(fragment));
      },
      componentInspector:panel=>{if(editor.programmingEnabled){componentInspector=panel;syncMindPanel();}},
      componentGeometry:(enabled,locate)=>{
        const geometry=geometryProperties(editor,enabled,locate??centerPropertySelection,"component");
        if(geometry){
          selectionFont(editor,geometry);
          if(editor.selectedIds.length>1)objectAlignment(geometry.form,editor,enabled,shortcutLabel,true);
        }
        return geometry;
      },
      componentMenu:(id,client)=>openArrange(id,client,canvas),
      blocked:()=>!!desktopMenuBlock()||reopening||closingDesktop,canExport:()=>!webJoin&&!importsBusy()&&canUseMindMapFile(),
      command:runDesktopCanvasCommand,download:downloadAttachment,shortcut:selectionShortcut,locate:locateInteraction,
      text:()=>{placement.choose("transparent");armText(true,"sticky");},
      native:(tx,ops)=>planBoardOperations(editor,tx,ops),signal,notify:clipboardStatus,
      outlineEditor,focusOutlineTopic,selectedTopic:singleTopicSelection,editCaption,
      mask:hidden=>{
        if(interactionMask===hidden)return;
        interactionMask=hidden;priorPaint=undefined;lastPick=undefined;projector.setHidden(hidden??editor.hiddenIds);boardFind?.sync();invalidate();
      },
      hit:event=>{const hit=pickArea(local(event),event.pointerType==="touch").hit;
        if(hit){
          const id=hit.group.id,item=editor.doc.objects[id];
          if(item?.kind==="table")return {id,...cellAt(item,screenToWorld(local(event),editor.camera))};
          return hit.topicId?{id,topicId:hit.topicId}:{id};
        }}},
      {palette,kind,id:target,task:kind==="gantt"&&target===editor.selection?ganttSelection.current?.ref:undefined,
        point:screenToWorld({x:unobstructedCenter(viewport.clientWidth),y:viewport.clientHeight/2},editor.camera)});
  }).catch(error=>clipboardStatus((kind==="gantt"||kind==="gantt-settings"?tr("未能加载甘特图 · "):tr("未能加载组件 · "))+error.message,true));
}
function openTopicMenu(ref:TopicRef,client:Point,anchor:"pointer"|"control"="pointer"):boolean{
  if(lockControlsBusy()||textOverlay.active)return false;
  const map=getMap(editor,ref.mapId),topic=map?.topics[ref.topicId];
  if(!map||!topic||editor.isLocked(map.id)||editor.isHidden(map.id))return false;
  const ids=editor.selectedIds,ranges=editor.selectedTopics;
  const keepSelection=ids.includes(ref.mapId)&&!mind.selected&&(ranges.get(ref.mapId)?.has(ref.topicId)??true);
  if(editor.groupAt(ref.mapId)||keepSelection&&(editor.canGroup||ids.length>1&&ids.some(id=>!ranges.has(id)))){
    openArrange(ref.mapId,client,canvas,undefined,anchor);return true;
  }
  const copyRange=keepSelection&&editor.selectedElementCount>1&&ids.every(id=>ranges.has(id));
  dismissArrange();if(!keepSelection)enterMind(ref);
  const generation=editor.generation,completion=topicCompletionAction(map,topic),root=ref.topicId===map.rootId;
  const runOnTopic=(run:()=>void)=>()=>{
    dismissArrange(true);
    if(generation!==editor.generation||map!==getMap(editor,ref.mapId)||editor.isLocked(map.id)||editor.isHidden(map.id))return;
    if(keepSelection)enterMind(ref);
    run();
  };
  const clipboard=(action:"cut"|"copy"|"paste",label:string):MenuEntry=>({
    key:action,label,shortcut:copyRange?undefined:shortcutLabel(action),disabled:action==="cut"&&root,
    run:runOnTopic(()=>void topicClipboardAction(action,ref)),
  });
  const copy=clipboard("copy",tr("复制节点"));
  const markdown={key:"copy-markdown",label:tr("复制为 Markdown"),run:runOnTopic(()=>void copyAsMarkdown(ref.mapId,ref.topicId))};
  const items=topicMenuItems(map,topic);
  function topicMenuItems(map:MindMap,topic:MindMap["topics"][string]){
    return selectionMenu({
      copy:copyRange?copySelectionItem(tr("复制所选节点")):copy,cut:clipboard("cut",tr("剪切节点")),paste:clipboard("paste",tr("粘贴为子节点")),
      output:selectionOutput({key:"save-component",label:tr("保存为组件…"),run:()=>{
        dismissArrange(true);
        if(generation!==editor.generation||map!==getMap(editor,ref.mapId))return;
        if(!copyRange)editor.select(ref.mapId);
        openInteractions(false,"components",ref.mapId);
      }},...(copyRange?[copy,markdown]:[markdown])),
      layerLabel:copyRange?tr("所选脑图的图层"):tr("整张脑图的图层"),layers:desktop?[]:arrangeItems(layerArrangeGroup),
      visibility:!desktop&&layers&&!copyRange?{key:"visibility",label:tr("隐藏整张脑图"),shortcut:shortcutLabel("layer-hide"),
        run:runOnTopic(()=>changeVisibility([ref.mapId],false))}:undefined,
      actions:[
        copyRange?summaries.menu():undefined,
        {key:"select-map",label:tr("选择整图"),hidden:!desktop,run:runOnTopic(()=>{exitMind();editor.select(ref.mapId);refreshMind();})},
        {key:"child-topic",label:tr("新增子主题"),shortcut:shortcutLabel("mind-child"),run:runOnTopic(()=>requestTopic("child"))},
        {key:"sibling-topic",label:tr("新增同级主题"),hidden:root,shortcut:shortcutLabel("mind-sibling"),run:runOnTopic(()=>requestTopic("sibling"))},
        {key:"topic-parent",label:tr("返回上级主题"),hidden:root||copyRange,shortcut:shortcutLabel("mind-parent"),
          run:runOnTopic(()=>focusAncestor(ref,false))},
        {key:"topic-indent",label:tr("降级为子主题"),hidden:root||copyRange,disabled:!levelDrop(map,topic.id,true),
          shortcut:shortcutLabel("outline-indent"),run:runOnTopic(()=>adjustTopicLevel(ref,true))},
        {key:"topic-outdent",label:tr("提升一级"),hidden:root||copyRange,disabled:!levelDrop(map,topic.id,false),
          shortcut:shortcutLabel("outline-outdent"),run:runOnTopic(()=>adjustTopicLevel(ref,false))},
        noteMenuItem({objectId:ref.mapId,topicId:ref.topicId},topic.note),
        {key:"task-link",label:tr("绑定任务…"),hidden:!!copyRange||!!editor.groupAt(map.id),run:runOnTopic(()=>taskLinks.inspector.overview({id:map.id,key:topic.id}))},
        {key:"completion",label:completion.label,hidden:desktop&&root,shortcut:shortcutLabel("mind-complete"),run:runOnTopic(()=>changeTopicCompletion(ref,completion.complete))},
        {key:"to-markdown",label:tr("转换为 Markdown 文档"),hidden:desktop||!root,run:runOnTopic(()=>convertMarkdownObject(ref.mapId,"markdown"))},
      ],
      structure:copyRange?[]:[pictureMenu({kind:"topic",id:map.id,topicId:topic.id},runOnTopic,
        {key:"edit-topic",label:tr("编辑主题"),run:runOnTopic(()=>requestTopic())})],
      locks:desktop||copyRange?[]:[{key:"lock",label:tr("锁定整张脑图"),shortcut:shortcutLabel("lock"),run:runOnTopic(()=>changeObjectLocks(true))}],
      remove:desktop&&root?undefined:{key:"delete-topic",label:root?tr("删除整张脑图"):desktop&&topic.childIds.length?
        tr("删除整个分支")+" ("+branchSelection(map,new Set([topic.id]))!.all.size+")":topic.childIds.length?tr("删除此分支"):tr("删除主题"),
        shortcut:android?undefined:shortcutLabel("delete"),run:runOnTopic(()=>deleteFocusedTopic(ref))},
    });
  }
  showArrange(canvas,items,tr("脑图节点操作"),client);
  return true;
}
function separateObjects(){
  if(!lockControlsBusy())void avoidance?.separate(message=>window.confirm(message));
}
function openArrange(id:Id|undefined,client:Point,source:HTMLElement,pinIndex?:number,anchor:"pointer"|"control"="pointer"){
  dismissArrange();
  if(editor.readOnly||lockControlsBusy())return false;
  formatBar.close();
  if(avoidance)updateScene();
  const rect=canvas.getBoundingClientRect();
  const point=screenToWorld(clientToScreen(client,{x:rect.left,y:rect.top}),editor.camera);
  if(id!==undefined){
    if(!editor.isInEditingScope(id)||!objectById(editor.doc,id))return false;
    showArrange(source,objectMenu(id,source===canvas&&anchor==="pointer"?point:undefined,pinIndex),tr("对象操作"),client);
  }else{
    if(source!==canvas)return false;
    canvasMenuWorld=point;
    const item=(key:string,label:string,action:()=>void,shortcut=key):MenuEntry=>({
      key,label,shortcut:shortcutLabel(shortcut),
      run:()=>{if(canvasMenuWorld!==point)return;dismissArrange(true);if(!lockControlsBusy())action();}
    });
    if(lite()){
      showArrange(source,menuGroups([
        item("write",tr("写字"),()=>{activateSelectionTool();placeCard("sticky",point,"transparent");},"add-text"),
        item("paste",tr("粘贴到此处"),()=>void desktopClipboard("paste",point)),
        item("insert-image",tr("插入图片"),()=>{activateSelectionTool();openPicturePicker();},"tool-image"),
        pinPicker?item("desktop-pins",tr("钉到桌面…"),()=>pinPicker?.open()):undefined,
      ],[item("all",tr("全选可见对象"),selectBoardObjects,"select-all"),item("fit",tr("查看整板"),fit)]),tr("画布操作"),client);
      return true;
    }
    const insert=menuBranch("insert",tr("在此添加"),[
      item("node",tr("添加流程节点"),()=>{activateSelectionTool();placeProcess(point);},"add-node"),
      item("picture-node",tr("添加图片流程节点…"),()=>{activateSelectionTool();openPicturePicker({kind:"new-node",at:point});}),
      item("gantt",tr("添加甘特图"),()=>placeGantt(placementBox("gantt",worldToScreen(point,editor.camera),editor.camera,undefined,editor.activeGrid))),
      item("calendar",tr("添加日历"),()=>placeCalendar({at:gridTarget(point,editor.activeGrid)})),
      item("todo",tr("添加待办清单"),()=>placeTodo({at:gridTarget(point,editor.activeGrid)})),
      item("tier",tr("添加分档榜单"),()=>placeTier({at:gridTarget(point,editor.activeGrid)}),"tool-tier"),
      item("timer",tr("添加计时器"),()=>placeTimer({at:gridTarget(point,editor.activeGrid)})),
      item("calculator",tr("添加计算卡片"),()=>{activateSelectionTool();placeCard("calculator",point);}),
      item("text",tr("添加文字"),()=>{activateSelectionTool();placeCard("sticky",point,"transparent");},"add-text"),
    ]);
    const visible=editor.doc.order.some(key=>!editor.isHidden(key));
    const gantt=menuBranch("board-gantt",tr("全板甘特图"),[
      item("place-task-gantt",tr("插入甘特图 · 全板任务"),()=>{
        armText(true,"task-gantt");canvas.focus({preventScroll:true});
      }),
      item("view-board-gantt",tr("查看全板甘特图"),()=>{activateSelectionTool();openBoardGantt(point);}),
    ]);
    const board=menuGroups([
      editor.doc.order.length?item("copy-board-markdown",tr("复制整张画布为 Markdown"),copyBoardMarkdown):undefined,
      editor.programmingEnabled?item("board-program",tr("开发工作台…"),()=>openInteractions(false,"automation")):undefined,
    ]);
    const separate=visible&&avoidance?.hasOverlap()?item("separate",tr("分开已有重叠…"),separateObjects):undefined;
    showArrange(source,menuGroups([
      item("paste",tr("粘贴到此处"),()=>void desktopClipboard("paste",point)),insert,gantt,
      pinPicker?item("desktop-pins",tr("钉到桌面…"),()=>pinPicker?.open()):undefined,
      visible?item("all",tr("全选可见对象"),selectBoardObjects,"select-all"):undefined,
    ],separate&&editor.lockCount&&board.length>1?[menuBranch("board",tr("画板操作"),board)]:board,[
      separate,
      editor.lockCount?item("unlock-all",tr("解锁全部对象"),()=>changeObjectLocks(false,true)):undefined,
      item("fit",tr("查看整板"),fit),
    ]),tr("画布操作"),client);
  }
  return true;
}
function previewDownstream(source=arrangeSource){
  if(lockControlsBusy()||!wholePathMode()||!source)return;
  updateScene();
  const plan=downstream.preview();
  const items:MenuEntry[]=plan.state==="planned"?[
    {key:"apply-downstream",label:tr("应用排列"),run:()=>{
      if(!lockControlsBusy()){
        const message=downstream.apply();
        if(message)savedHint=message;
      }
      dismissArrange(true);updateStatus();
    }},
    {key:"cancel-downstream",label:tr("取消预览"),run:()=>dismissArrange(true)},
  ]:[
    {key:"feedback",status:true,label:plan.message},
    {key:"cancel-downstream",label:tr("关闭"),run:()=>dismissArrange(true)},
  ];
  showArrange(source,items,tr("排列后续节点"),arrangePoint);
}
function propertyMenuItems(current:()=>boolean,single?:BoardObject):MenuEntry[]{
  const flow=single?.kind==="shape"&&!isCard(single)&&!isComponentOrGantt(single)?single:undefined;
  const swatch=flow&&(activeTheme==="dark"?darkFlowPaint(flow):{fill:flow.fill,stroke:flow.stroke});
  return formatBar.objectSections.filter(section=>section.key!=="group"&&section.key!=="alignment").map(section=>({
    key:"properties-"+section.key,swatch:section.key==="outline"?swatch:undefined,
    label:section.key==="outline"&&flow?tr("节点外观…"):section.key==="label"&&single?.kind!=="connector"?tr("文字样式…"):
      section.key==="font"&&!single?tr("统一字体…"):section.label+"…",run:()=>{
      const origin=viewport.getBoundingClientRect(),point=arrangePoint;
      dismissArrange(true);
      if(!point||!current())return;
      placeOverlay();
      formatBar.openContextSection(section,{x:point.x-origin.left,y:point.y-origin.top},()=>canvas.focus({preventScroll:true}));
    },
  }));
}
function selectionOutput(save?:MenuEntry,...additional:MenuEntry[]):MenuEntry{
  const {generation,selectedIds,selectedTopics,doc}=editor;
  const run=(action:"copy"|"export",format:"png"|"svg")=>()=>{
    dismissArrange(true);
    if(generation!==editor.generation||doc!==editor.doc||selectedIds!==editor.selectedIds||selectedTopics!==editor.selectedTopics)return;
    void selectionImage(action,format);
  };
  return menuBranch("export-selection",webJoin?tr("复制"):tr("复制与导出"),[
    {key:"copy-selection-png",label:tr("复制为 PNG"),run:run("copy","png")},
    {key:"copy-selection-svg",label:tr("复制为 SVG"),run:run("copy","svg")},
    ...additional,
  ],[
    {key:"export-selection-png",label:tr("导出为 PNG…"),run:run("export","png")},
    {key:"export-selection-svg",label:tr("导出为 SVG…"),run:run("export","svg")},
  ],[save,pinPicker?{key:"pin-selection",label:tr("将选区钉到桌面…"),run:()=>{
    dismissArrange(true);
    if(generation===editor.generation&&selectedIds===editor.selectedIds)pinPicker?.open(true);
  }}:undefined]);
}
function objectDeleteLabel(item:BoardObject):string{
  if(isGantt(item))return tr("删除甘特图");
  if(isComponent(item))return tr("删除组件");
  if(isTierCard(item))return tr("删除分档榜单");
  if(isCard(item))return item.content.kind==="todo"?tr("删除待办清单"):item.content.kind==="calculator"?tr("删除计算卡片"):item.content.kind==="markdown"?tr("删除文档"):tr("删除便签");
  switch(item.kind){
    case "shape":return tr("删除节点");
    case "connector":return tr("删除连线");
    case "image":return tr("删除图片");
    case "attachment":return tr("删除附件");
    case "section":return tr("删除区域框");
    case "gantt":return tr("删除甘特图");
    case "timer":return tr("删除计时器");
    case "calendar":return tr("删除日历");
    case "ink":return tr("删除笔迹");
    case "path":return tr("删除路径");
    case "table":return tr("删除表格");
    case "text":return tr("删除文字");
    case "mindmap":return tr("删除整张脑图");
  }
}
function objectMenu(id:Id,pasteAt?:Point,pinIndex?:number):MenuEntry[]{
  activateSelectionTool();
  if(editor.isHidden(id))return [{key:"visibility",label:restoreCaption(id),run:()=>{
    dismissArrange(true);if(editor.isHidden(id))changeVisibility([id],true);
  }}];
  if(!editor.selectedIds.includes(id))editor.select(id);
  const pin=pinIndex!==undefined&&flow.selectWaypoint(id,pinIndex);
  if(pin){updateChrome();invalidate();}
  const {doc,generation,selectedIds,selectedTopics,selectionLocked:locked,lockRevision,visibilityRevision}=editor;
  const range=tables.range,single=selectedIds.length===1?doc.objects[id]:undefined;
  const current=()=>!lockControlsBusy()&&!textOverlay.active&&generation===editor.generation&&doc===editor.doc&&
    selectedIds===editor.selectedIds&&selectedTopics===editor.selectedTopics&&range===tables.range&&
    lockRevision===editor.lockRevision&&visibilityRevision===editor.visibilityRevision;
  const run=(action:()=>void)=>()=>{dismissArrange(true);if(current())action();};
  const command=(key:string,label:string,action:()=>void,shortcut=key):MenuEntry=>
    ({key,label,shortcut:shortcutLabel(shortcut),run:run(action)});
  const clipboard=(key:"copy"|"cut"|"paste",label:string,disabled=false):MenuEntry=>({
    key,label,disabled,shortcut:shortcutLabel(key),run:run(()=>{
      canvas.focus({preventScroll:true});
      void desktopClipboard(key,key==="paste"&&!range?pasteAt:undefined);
    }),
  });
    if(ganttSelection.current&&isChart(single))return [
      command("task",tr("编辑排期"),()=>expandChart(single),"edit"),
    command("chart",tr("选择甘特图"),selectGanttChart),
  ];
  if(desktopProperties?.detail)desktopProperties.leaveDetail();
  if(desktop&&pin)return [
    command("select-connector",tr("选择连线"),()=>{flow.cancel();updateChrome();invalidate();}),
    {...command("pin",tr("删除此拐点"),()=>flow.removeSelectedWaypoint(),"delete"),danger:true},
  ];
  if(desktop&&range&&!locked&&single?.kind==="table")return selectionMenu({
    copy:clipboard("copy",tr("复制单元格")),cut:clipboard("cut",tr("剪切单元格")),paste:clipboard("paste",tr("粘贴")),
    actions:[
      command("edit-cell",tr("编辑单元格"),()=>tables.startEdit(),"edit"),
      command("select-row",tr("选择所在行"),()=>tables.selectBands("row")),
      command("select-col",tr("选择所在列"),()=>tables.selectBands("col")),
      command("select-table",tr("选择整表"),()=>tables.select()),
    ],
    remove:command("clear-cells",tr("清空单元格"),()=>tables.clearCells(),"delete"),
  });
  const properties:MenuEntry[]=[];
  addPropertyCommands();
  const edit:MenuEntry[]=[],options:MenuEntry[]=[],output:MenuEntry[]=[],layout:MenuEntry[]=[],structure:MenuEntry[]=[],locks:MenuEntry[]=[];
  let note:MenuEntry|undefined;
  addMemberCommands();
  const groups=availableGroupActions().filter(action=>action!=="enter").map(action=>({
    key:"group-"+action,group:action,label:groupLabel(action),shortcut:groupKey(action),
    run:run(()=>invokeGroup(action)),
  }));
  addLockCommands();
  const multiple=selectedIds.length>1;
  addLayoutCommands();
  const group=editor.selectedGroup;
  const remove=group?tr("删除整个分组"):single?objectDeleteLabel(single):tr("删除 ")+editor.selectedElementCount+tr(" 个对象");
  return selectionCommands();

  function addPropertyCommands(){
    if(!locked){
      if(componentOwned){
        if(componentInspector&&!zen)properties.push(command("component-properties",tr("组件属性…"),openMindPanel,"toggle-mind-properties"));
      }else if(mindDockSelection()){
        if(mindPanelAvailable)properties.push(command("map-properties",tr("脑图属性…"),openMindPanel,"toggle-mind-properties"));
      }else if(single?.kind!=="attachment")properties.push(...propertyMenuItems(current,single));
    }
  }

  function addMemberCommands(){
    // Commands that would operate on just one hit member do not belong to the group.
    if(single){
      const ref={objectId:id,...(single.kind==="mindmap"?{topicId:single.rootId}:{})};
      const target=elementNoteTarget(doc,ref);
      if(target&&(!locked||target.note))note=noteMenuItem(ref,target.note);
      if(single.kind==="attachment"&&!single.web){
        edit.push(command("download-attachment",tr("下载附件"),()=>downloadAttachment(id)));
        for(const entry of attachmentCommands(single))edit.push(command(entry.id,entry.label,entry.run));
      }
      if(single.kind==="mindmap"||isCard(single)&&single.content.kind==="markdown"){
        const map=single.kind==="mindmap";
        output.push(command("copy-markdown",tr("复制为 Markdown"),()=>void copyAsMarkdown(id)));
        if(!locked)options.push(command("convert-markdown",map?tr("转换为 Markdown 文档"):tr("转换为脑图"),
          ()=>convertMarkdownObject(id,map?"markdown":"mindmap")));
      }
      if(single.kind==="section")edit.push(command("select-section-contents",tr("选择区域内对象"),()=>selectSectionContents(single)));
      if(!locked){
        addEditingCommands(single);
        addConversionCommands(single);
      }
    }

  }

  function addEditingCommands(single:BoardObject){
    if(single.kind==="shape"&&!single.content&&!single.assetId&&!("interaction" in single&&single.interaction)&&!editor.groupAt(id))
      options.push(command("task-link",tr("绑定任务…"),()=>taskLinks.inspector.overview({id,key:flowKey})));
  if(isChart(single))edit.unshift(command("edit",tr("展开甘特图"),()=>expandChart(single)));
    if(single.kind==="timer"&&timers&&!editor.groupAt(id)){
      edit.unshift(command("timer-rename",tr("计时器名称"),()=>timers?.activate(single,"rename")));
      if(timers.canEdit(single))edit.unshift(command("edit",tr("设置时长"),()=>timers?.activate(single,"edit")));
    }
    if(single.kind==="calendar"||single.kind==="section")
      edit.unshift(command("edit",single.kind==="calendar"?tr("编辑日程"):tr("编辑区域信息"),()=>editCaption(single)));
    if(single.kind==="path")edit.push(command("path-edit",tr("编辑顶点"),()=>beginPathMode(single)));
    if(single.kind==="table"){
      edit.push(command("edit",tr("编辑单元格"),()=>tables.startEdit()));
      if(range)edit.push(command("select-all",tr("选择整张表格"),()=>tables.select()));
    }
  }

  function addConversionCommands(single:BoardObject){
    const conversion=textConversionTarget(single);
    if(conversion)options.push(command("convert-text",textConversionLabels[conversion],()=>convertTextObject(id,conversion)));
    if(single.kind==="image"&&imageOptions){
      const asset=doc.assets[single.assetId];
      edit.push({...command("image-ratio",tr("锁定比例"),imageOptions.toggleRatio),checked:single.lockAspect!==false});
      if(isImageAsset(asset)&&imageCompanion(single,asset,"width",single.width,true)!==single.height)
        edit.push(command("image-restore",tr("恢复原始比例"),imageOptions.restoreRatio));
      edit.push({...command("image-shadow",tr("图片阴影"),imageOptions.toggleShadow),checked:single.shadow!==false});
    }
    if(single.kind==="shape"&&!isCard(single)&&!isComponentOrGantt(single)){
      const label=properties.findIndex(item=>item.key==="properties-label");
      structure.push(pictureMenu({kind:"node",id},run,label<0?undefined:properties.splice(label,1)[0]));
      layout.push({key:"downstream",label:tr("排列后续节点…"),shortcut:shortcutLabel("layout-downstream"),run:()=>{
        if(current())previewDownstream();else dismissArrange(true);
      }});
    }
}

  function addLockCommands(){
    if(!pin&&!selectedTopics.size&&!range){
      const all=editor.lockedSelectionCount===selectedIds.length;
      if(!all)locks.push(command("lock",tr("锁定所选对象"),()=>changeObjectLocks(true)));
      if(locked)locks.push(command("unlock",tr("解锁所选对象"),()=>changeObjectLocks(false),all?"lock":""));
    }
  }

  function addLayoutCommands(){
    if(!locked&&multiple&&!editor.selectedGroup&&selectedIds.every(key=>{
      const obj=doc.objects[key];
      return obj.kind==="connector"||obj.kind==="shape"&&!isCard(obj)&&!isComponentOrGantt(obj);
    })&&selectedIds.filter(key=>doc.objects[key].kind==="shape").length>=2){
      const history=editor.history;
      layout.push({key:"layout",label:tr("按连接关系整理所选流程"),shortcut:shortcutLabel("layout"),flowLayout:"true",
        run:()=>applyMenuLayout(current()&&history===editor.history)});
    }
    if(!locked&&avoidance?.hasOverlap())layout.push(command("separate",tr("分开已有重叠…"),separateObjects));
  }

  function selectionCommands(){
    return selectionMenu({
      copy:clipboard("copy",range?tr("复制单元格"):single?.kind==="image"?tr("复制原图"):tr("复制")),
      cut:clipboard("cut",range?tr("剪切单元格"):tr("剪切"),locked),paste:clipboard("paste",tr("粘贴"),!!range&&locked),
      duplicate:range?undefined:command("duplicate",tr("创建副本"),duplicateSelection),
      output:selectionOutput(single?.kind==="timer"?undefined:command("save-component",tr("保存为组件…"),()=>openInteractions(false,"components",id)),...output),
      actions:[...groups,...edit,...properties,...options,note],moreLabel:multiple?tr("文字与外观"):undefined,
      structure,layers:arrangeItems(layerArrangeGroup),
      layerTools:single||group?layout:undefined,layerLabel:(single||group)&&layout.length?tr("图层与排列"):undefined,
      visibility:layers?command("visibility",multiple?tr("隐藏所选图层"):tr("隐藏此层"),()=>changeVisibility(selectedIds,false),"layer-hide"):undefined,
      geometry:multiple&&!editor.selectedGroup&&!locked&&!selectedTopics.size?geometryArrangeGroups.map(group=>arrangeItems(group)):undefined,
      layout:multiple&&!group?layout:undefined,locks,
      remove:locked?undefined:pin?command("pin",tr("删除此拐点"),()=>flow.removeSelectedWaypoint(),"delete"):
        range?command("clear-cells",tr("清空单元格"),()=>tables.clearCells(),"delete"):
        command("delete-selection",remove,()=>deleteBoardSelection(editor),"delete"),
    });
  }
}
function enabledMenuItems(menu:HTMLElement){
  return Array.from(menu.querySelectorAll<HTMLButtonElement>("button:enabled")).filter(button=>button.getClientRects().length);
}
function focusArrange(menu:HTMLElement){
  const enabled=enabledMenuItems(menu);
  const first=enabled.find(button=>button.dataset.menuKey!=="submenu-return")??enabled[0];
  (first??menu).focus({preventScroll:true});first?.scrollIntoView({block:"nearest"});
}
function applyMenuLayout(current:boolean){
  const menu=arrangeSubmenu.hidden?ui.menu:ui.submenu;
  if(!current){
    dismissArrange(true);savedHint=tr("选区或画板已变化，请重新打开菜单。");updateStatus();return;
  }
  updateScene();const result=layoutSelectedFlow(editor,projector);
  if(result.state==="refused"){
    present(()=>menu.set(menu.read().flatMap(item=>item.status?[]:
      item.flowLayout?[{...item,description:"flow-layout-feedback"},{key:"feedback",status:true,label:result.message}]:[item])));
    placeArrange();required("flow-layout-feedback").scrollIntoView({block:"nearest"});return;
  }
  dismissArrange(true);savedHint=result.message;updateStatus();
}
bindMenuKeys();
function bindMenuKeys(){
  for(const menu of [arrangeMenu,arrangeSubmenu])ui.on(menu.id,"keydown",event=>{
    if(event.isComposing||event.keyCode===229)return;
    cancelMenuHover();
    const key=event.key;
    if(handleSubmenuKey())return;
    const active=document.activeElement as HTMLButtonElement;
    const across=active?.dataset.quick&&(key==="ArrowLeft"||key==="ArrowRight");
    if(!across&&key!=="ArrowDown"&&key!=="ArrowUp"&&key!=="Home"&&key!=="End")return;
    event.preventDefault();event.stopPropagation();
    if(menu===arrangeMenu)dismissArrangeSubmenu();
    let items=enabledMenuItems(menu);
    if(across)items=items.filter(button=>button.dataset.quick);
    if(menu===arrangeMenu&&(key==="ArrowDown"||key==="ArrowUp")){
      // The quick actions occupy one row. Return to the same column when moving back up.
      if(active?.dataset.quick)lastQuick=active;
      const column=lastQuick??items.find(button=>button.dataset.quick);
      items=items.filter(button=>!button.dataset.quick||button===column);
    }
    if(!items.length)return;
    const current=items.indexOf(active);
    const i=key==="Home"?0:key==="End"?items.length-1:
      key==="ArrowDown"||key==="ArrowRight"?(current+1)%items.length:(current-1+items.length)%items.length;
    items[i].focus({preventScroll:true});items[i].scrollIntoView?.({block:"nearest"});

    function handleSubmenuKey():boolean{
      if(key==="Tab"){dismissArrange(true);return true;}
      if(key==="Escape"||key==="ArrowLeft"&&arrangeSubmenuTrigger){
        event.preventDefault();event.stopPropagation();
        if(arrangeSubmenuTrigger)dismissArrangeSubmenu(true);else dismissArrange(true);
        return true;
      }
      if(key==="ArrowRight"&&event.target instanceof HTMLButtonElement&&event.target.getAttribute("aria-haspopup")==="menu"){
        event.preventDefault();event.stopPropagation();event.target.click();return true;
      }
      return false;
    }
  });
}
// A committed label can rebuild the inspector during pointerdown. Transfer focus
// to the equivalent live field and preserve a button's normal release-to-activate.
function matchingControl(host:HTMLElement,control:HTMLElement){
  return Array.from(host.querySelectorAll<HTMLElement>(control.tagName)).find(el=>control.dataset.topicId?el.dataset.topicId===control.dataset.topicId:control.id?el.id===control.id:
    control.getAttribute("name")?el.getAttribute("name")===control.getAttribute("name")&&
      (!(control instanceof HTMLInputElement)||control.type!=="radio"||control.value===(el as HTMLInputElement).value):
    control.getAttribute("aria-label")?el.getAttribute("aria-label")===control.getAttribute("aria-label"):el.textContent===control.textContent);
}
function finishForControl(event:Event){
  if(keepTextDraft())return;
  const control=event.target instanceof Element?event.target.closest<HTMLElement>("input,select,textarea,button"):null;
  const host=control&&(inspector.contains(control)?inspector:mindPanelFields.contains(control)?mindPanelFields:treeHost?.contains(control)?treeHost:undefined);
  if(!textOverlay.finishOutside(event.target)||!control||!host||host.contains(control))return;
  const next=matchingControl(host,control);
  if(!next)return;
  // The browser's pointer default would focus the detached field after this
  // listener returns and send focus back to body.
  if(event.type==="pointerdown")event.preventDefault();
  next.focus({preventScroll:true});
  if(event.type==="click"){event.preventDefault();event.stopPropagation();next.click();return;}
  if(event.type!=="pointerdown"||(event as PointerEvent).button!==0)return;
  if(next.tagName==="SELECT"||next instanceof HTMLInputElement&&next.type==="color"){
    try{(next as HTMLSelectElement|HTMLInputElement).showPicker();}catch{/* Native activation can still open the picker. */}
  }else if(next.tagName==="BUTTON"||next instanceof HTMLInputElement&&(next.type==="checkbox"||next.type==="radio")){
    const down=event as PointerEvent,watch=new AbortController();
    const options={capture:true,signal:watch.signal};
    listen(next,"click",()=>watch.abort(),options);
    listen(document,"pointercancel",()=>watch.abort(),options);
    listen(document,"pointerdown",()=>watch.abort(),options);
    listen(document,"pointerup",up=>{
      if(up.pointerId!==down.pointerId)return;
      const over=document.elementFromPoint(up.clientX,up.clientY);
      const samePoint=Math.hypot(up.clientX-down.clientX,up.clientY-down.clientY)<5;
      setTimeout(()=>{
        if(!watch.signal.aborted&&next.isConnected&&(samePoint||next.contains(over)))next.click();
        watch.abort();
      },0);
    },options);
  }

  function keepTextDraft():boolean{
    // Pointer navigation must not commit a text draft or take the canvas keyboard focus.
    if(isCanvasNavigation(event.target)){
      if(event.type==="pointerdown"&&(textOverlay.active||document.activeElement===canvas))event.preventDefault();
      return true;
    }
    if(event.target instanceof Element&&event.target.closest("#desktop-more,#zen-mode,[data-zen-command=zen-mode]")){
      if(textOverlay.inComposition||composingLayerSearch){event.preventDefault();event.stopPropagation();return true;}
      if(textOverlay.active&&event.type==="pointerdown")event.preventDefault();
      return true;
    }
    if(event.target instanceof Node&&(formatBar.root.contains(event.target)||inspector.contains(event.target)))return true;
    if(!textOverlay.active||desktop&&reopening)return true;
    // The dock can hide or remount Redo, including on a cold start in Pro mode.
    if(event.target instanceof Element&&(event.target.closest("#redo,[data-workbench-command=redo]")||
      desktop&&!webJoin&&required("desktop-theme-toggle").contains(event.target))){
      if(event.type==="pointerdown")event.preventDefault();
      return true;
    }
    return false;
  }
}
// Finish against the original reference before the same click can select another object.
function finishOutsideNote(event:Event){
  const view=activeNote(),target=event.target;
  if(!view||closingDesktop||!(target instanceof Element)||noteEditor.contains(target)||
    target.closest('#tool-element-notes[aria-expanded="true"],dialog[open]'))return true;
  if(view.finish("save",false))return true;
  event.preventDefault();event.stopPropagation();return false;
}
listen(document,"pointerdown",event=>{
  if(event.target instanceof Element&&event.target.closest("#board-find,[data-zen-command=board-find]")){
    if(!canSearchBoard()){event.preventDefault();event.stopImmediatePropagation();}
    return;
  }
  if(chartEditor.active&&event.target!==required("gantt-cell-editor")&&!chartEditor.finish()){
    event.preventDefault();event.stopImmediatePropagation();return;
  }
  if(!finishOutsideNote(event))return;
  if(zenProperties&&event.target instanceof Node&&!mindPanel.contains(event.target))closeMindPanel(false);
  if(!elementNoteBubbles.owns(event.target))elementNoteBubbles.clearSelection();
  if(event.target!==canvas)finishForControl(event);
  if(!arrangeMenu.hidden&&event.target instanceof Node&&!arrangeMenu.contains(event.target)&&
    !arrangeSubmenu.contains(event.target))dismissArrange();
},true);
listen(document,"focusin",event=>{
  if(!finishOutsideNote(event))return;
  if(menuDrop&&event.target instanceof Node&&!arrangeMenu.contains(event.target))dismissArrange();
  finishForControl(event);
},true);
// Keyboard and accessibility activation can click a control without a pointerdown.
listen(document,"click",event=>{if(event.detail===0&&finishOutsideNote(event))finishForControl(event);},true);
function inOutlineEditor(target:EventTarget|null){
  return outlineEditor.active&&target instanceof Node&&outlineEditor.root.contains(target);
}
function inBoardSearch(target:EventTarget|null){
  return target instanceof Element&&!!target.closest("#board-search");
}
// Outside the canvas plain keys (including Enter and Space) belong to the focused control.
function isWorkspaceAccelerator(event:KeyboardEvent){
  return event.ctrlKey||event.metaKey||event.altKey||/^F\d+$/.test(event.key);
}
listen(document,"wheel",event=>{
  if(event.target===canvas||textOverlay.inComposition||isCanvasNavigation(event.target)||
    event.target instanceof Element&&event.target.closest("#desktop-more-menu"))return;
  if(inOutlineEditor(event.target))return;
  if(!(event.target instanceof Node&&(formatBar.root.contains(event.target)||inspector.contains(event.target))))textOverlay.finishOutside(event.target);
},{capture:true,passive:true});
listen(root,"wheel",event=>{
  const field=event.target;
  if(!(field instanceof HTMLInputElement)||field.type!=="number"||field!==document.activeElement||event.defaultPrevented)return;
  // Chromium can step a focused number before the containing panel scrolls.
  event.preventDefault();
  if(event.ctrlKey||event.metaKey)return;
  const mode=event.deltaMode as 0|1|2;
  const delta=event.shiftKey&&!event.deltaX?{x:event.deltaY,y:0}:{x:event.deltaX,y:event.deltaY};
  for(let panel=field.parentElement;panel&&panel!==root;panel=panel.parentElement){
    const style=getComputedStyle(panel);
    const x=panel.scrollWidth>panel.clientWidth&&/^(auto|scroll)$/.test(style.overflowX);
    const y=panel.scrollHeight>panel.clientHeight&&/^(auto|scroll)$/.test(style.overflowY);
    if(!x&&!y)continue;
    const pixels=normalizeWheel(delta,mode,16,{x:panel.clientWidth,y:panel.clientHeight});
    panel.scrollBy({left:x?pixels.x:0,top:y?pixels.y:0,behavior:"instant"});
    break;
  }
},{passive:false});
// File commands also work while editing. Keep unmodified keys and native text
// shortcuts in the focused field, and never run commands behind a modal.
listen(document,"keydown",event=>{
  if(handlePrint())return;
  if(ignoreControlShortcut())return;
  const command=shortcuts().match(event);
  if(boardFind?.active&&command==="save"&&inBoardSearch(event.target)){
    event.preventDefault();event.stopPropagation();
    if(!event.repeat)void save();
    return;
  }
  if(!command||lite()&&!liteCommand(command))return;
  if(!handleControlEdit(command))handleFileShortcut(command);

  function handleFileShortcut(command:string){
    const saveCommand=command==="save";
    if(!saveCommand&&(!desktop||!desktopFileKeys.has(command)))return;
    if(event.target instanceof Element&&event.target.closest("dialog:not(#desktop-file-center)"))return;
    const outline=inOutlineEditor(event.target),editing=textOverlay.active||outline;
    if(ignoreShortcut(event.target)&&(!editing||shortcuts().changed(command)&&!/^F\d+$/.test(event.key)))return;
    if(saveCommand&&!editing&&(!desktop||keyboardLayer(event.target)))return;
    event.preventDefault();event.stopPropagation();if(event.repeat)return;
    if(textOverlay.active&&saveCommand){
      textOverlay.finishOutside(null);
      if(outline)outlineEditor.focus();else canvas.focus({preventScroll:true});
    }
    if(desktop)ui.dispatch("workbench-command-"+(command==="desktop-open"?"open-project":command),"click",event);
    else void save();
  }

  function handlePrint():boolean{
    if(ui.printSource.read()||ui.shortcutDialog.read())return true;
    if(!event.defaultPrevented&&!event.isComposing&&event.keyCode!==229&&!textOverlay.inComposition&&
      shortcuts().match(event)==="project-print"&&(!shortcuts().changed("project-print")||!ignoreShortcut(event.target))){
      event.preventDefault();event.stopPropagation();
      if(!event.repeat&&!root.querySelector("dialog[open]:not(#desktop-file-center)")){
        desktopFileCenter?.close();
        controlShortcut("project-print",event);
      }
      return true;
    }
    return false;
  }

  function ignoreControlShortcut():boolean{
    if(event.target===canvas||event.defaultPrevented||ui.shortcutDialog.read()||ui.latexDialog.read()||ui.dockDialog.read()||notesDialog.open||ui.pngSource.read()||
      ganttDialog.open||timelineDialog.open||textOverlay.inComposition||event.isComposing||event.keyCode===229)return true;
    if(!isWorkspaceAccelerator(event)&&
      !(outlineEditor.active&&event.target instanceof HTMLElement&&event.target.dataset.outlineTopic))return true;
    return false;
  }

  function handleControlEdit(command:string){
    const note=activeNote();
    if(note&&command==="save"){
      event.preventDefault();event.stopPropagation();
      if(!event.repeat&&note.finish("save"))void save();
      return true;
    }
    if(command.startsWith("format-")&&textOverlay.active&&
      (event.target===textOverlay.field||event.target instanceof Node&&textOverlay.card?.frame.contains(event.target))){
      if(formatBar.formatShortcut(command)){event.preventDefault();event.stopPropagation();}
      return true;
    }
    if(command==="toggle-mind-properties"&&event.target===textOverlay.field&&(openMindPanel()||formatBar.focus())){
      event.preventDefault();event.stopPropagation();return true;
    }
    if(dayEditor.active&&command==="save"){
      event.preventDefault();event.stopPropagation();
      if(!event.repeat&&dayEditor.finish(true,true))void save();
      return true;
    }
    return false;
  }
},true);
listen(window,"blur",()=>{outlineEditor.cancelDrag();touchMenuPress=undefined;hoverPoint=undefined;flow.clearHover();requestPointerFeedback();dismissArrange();});
listen(window,"resize",placeArrange);
listen(arrangeMenu,"scroll",()=>{cancelMenuHover();placeArrangeSubmenu();});
// After a pinch or a sheet transition Android may send touchend without a click.
// Only synthesize activation for a stationary tap on the same menu opener.
function bindMenuTap(host:HTMLElement,selector:string){
  let tap:{button:HTMLElement;start:Touch}|undefined;
  function sameContact(start:Touch,point:Touch){
    return start.identifier===point.identifier&&Math.hypot(start.clientX-point.clientX,start.clientY-point.clientY)<8;
  }
  listen(host,"touchstart",event=>{
    const button=event.target instanceof Element?event.target.closest<HTMLElement>(selector):null;
    tap=button&&event.touches.length===1?{button,start:event.touches[0]}:undefined;
  },{passive:true});
  listen(host,"touchmove",event=>{
    if(tap&&(event.touches.length!==1||!sameContact(tap.start,event.touches[0])))tap=undefined;
  },{passive:true});
  listen(host,"touchcancel",()=>{tap=undefined;});
  listen(host,"touchend",event=>{
    const current=tap;tap=undefined;
    if(!current||!event.cancelable||event.defaultPrevented||event.touches.length||event.changedTouches.length!==1)return;
    const point=event.changedTouches[0];
    if(!sameContact(current.start,point)||!current.button.contains(document.elementFromPoint(point.clientX,point.clientY)))return;
    event.preventDefault();
    if(current.button===host)host.focus({preventScroll:true});
    current.button.click();
  },{passive:false});
}
bindMenuTap(arrangeMenu,'button[aria-haspopup="menu"]:enabled');
listen(window.visualViewport,"resize",placeArrange);
listen(window.visualViewport,"scroll",placeArrange);
listen(canvas,"contextmenu",event=>{
  event.preventDefault();
  // The browser can dispatch contextmenu on press or release. Handle the tracked mouse gesture once on release.
  if(event.button===2&&event.pointerId===rightContextPointer)return;
  if(ink.drawing||event.pointerType==="pen"&&event.button!==2)return;
  if(event.pointerType==="touch"||touchMenuPress||multiSelect)return;
  openCanvasContextMenu(local(event),{x:event.clientX,y:event.clientY},event.pointerType==="touch");
});
function insideSelectionFrame(point:Point){
  // Use the painted CSS-pixel frame, including its padding and partial topic ranges.
  const group=editor.transformableGroup;
  if(group){
    const box=editor.groupFrame(group,()=>projector.selectedBounds(editor.selectedIds));
    if(box){
      const local=worldToLocal(screenToWorld(point,editor.camera),box);
      return local.x>=0&&local.y>=0&&local.x<=box.width&&local.y<=box.height;
    }
  }
  const paint=priorPaint,frame=paint?.selectionFrame;
  return frame&&paint.doc===editor.doc&&paint.camera===editor.camera&&paint.visibility===editor.visibilityRevision&&
    paint.selection===editor.selectedIds&&paint.topics===editor.selectedTopics&&
    point.x>=frame.min.x&&point.x<=frame.max.x&&point.y>=frame.min.y&&point.y<=frame.max.y;
}
function openCanvasContextMenu(point:Point,client:Point,touch=false){
  if(editor.readOnly||summaries.picking)return;
  if(openSummaryMenu())return;
  if(multiSelect){activateSelectionTool();updateChrome();}
  const topic=contextTopic();
  if(topic&&openTopicMenu(topic,client))return;
  const pin=!editor.selectedGroup&&editor.tool==="select"&&!space&&!inkArmed&&!textArmed&&!paths.mode&&!mind.active&&!mind.armed&&!flow.working?
    flow.waypointAt(point,touch):undefined;
  const id=pin?.id??targetAt(point,touch);
  if(id===undefined&&insideSelectionFrame(point)){
    if(!editor.selectedTopics.size||editor.canGroup){openArrange(editor.selection,client,canvas);return;}
    // A gap has no individual topic to edit, delete or use as a paste target.
    dismissArrange();
    if(lockControlsBusy())return;
    formatBar.close();
    const topicsOnly=editor.selectedIds.every(key=>editor.selectedTopics.has(key));
    showArrange(canvas,selectionMenu({actions:[summaries.menu()],copy:copySelectionItem(topicsOnly?tr("复制所选节点"):tr("复制所选对象")),output:selectionOutput()}),tr("选区操作"),client);
    return;
  }
  openArrange(id,client,canvas,pin?.index);

  function openSummaryMenu():boolean{
    if(editor.doc.schemaVersion>=15&&editor.tool==="select"&&!inkArmed&&!paths.mode&&!flow.mode&&!mind.armed&&!textArmed){
      const hit=pickArea(point,touch).hit;
      if(hit?.summary&&summaries.context(hit.group.id,hit.summary,items=>showArrange(canvas,items,tr("概要"),client)))return true;
    }
    return false;
  }

  function contextTopic(){
    return editor.tool==="select"&&!space&&!inkArmed&&!textArmed&&!paths.mode&&!mind.armed&&!flow.working&&(!flow.mode||flow.mode==="connect")?
      mind.at(point,touch):undefined;
  }
}
if(layers)bindTouchMenu(layers,".layer",lifetime.signal);
bindTouchMenu(outlineEditor.root,"[data-outline-topic]",lifetime.signal);
ui.on("layers","contextmenu",event=>{
  const row=keyboardLayer(event.target);
  if(!row)return;
  event.preventDefault();openArrange(row.dataset.id,{x:event.clientX,y:event.clientY},row);
});
const wheelPrefs=wheelPreference("editor",!!webJoin);
ui.patch("wheel-mode",{value:wheelPrefs.mode});
ui.on("wheel-mode","change",event=>{
  wheelPrefs.set((event.target as HTMLSelectElement).value);ui.preferences.changed();
  ui.patch("wheel-mode",{value:wheelPrefs.mode});
});
const navigatingLocked=()=>Boolean(filesOnCanvas.drag||rightPress||paths.pointer||ink.drawing||flow.pointer||mind.pointer||textPointer||editor.busy);
function zoomInput(point:Point,factor:number,reset=false){
  if(!smoothZoom||!motionAllowed()){
    editor.zoomAt(point,reset?1/editor.camera.zoom:factor);
    return;
  }
  zoomMotion.push(editor.camera,point,factor,performance.now(),reset);
  if(zoomMotion.active)requestDisplay();
}
function zoomBy(factor:number,reset=false){
  if(navigatingLocked()||workspaceRoot.hasAttribute("data-layout-editing"))return;
  const {left,right,top,bottom}=overlayViewport(viewport.getBoundingClientRect());
  zoomInput({x:(left+right)/2,y:(top+bottom)/2},factor,reset);
}
const navigationActions={
  fit:()=>{if(!navigatingLocked())fit();},
  "zoom-in":()=>zoomBy(zoomStep),
  "zoom-out":()=>zoomBy(1/zoomStep),
  "zoom-reset":()=>zoomBy(1,true),
};
bindNavigationCommands();
function bindNavigationCommands(){
  for(const [id,run] of Object.entries(navigationActions)){
    ui.on(id,"click",event=>{
      run();
      if(event.detail&&!boardFind?.active&&!textOverlay.active&&document.activeElement!==canvas)canvas.focus({preventScroll:true});
    });
    ui.on(id,"keydown",event=>{
      if(event.defaultPrevented||event.isComposing||event.keyCode===229||textOverlay.active||
        event.key==="Enter"||event.key===" "||event.key==="Tab"||workspaceRoot.hasAttribute("data-layout-editing"))return;
      if(event.key==="Escape"){
        event.preventDefault();canvas.focus({preventScroll:true});return;
      }
      const action=shortcuts().match(event);
      if(action&&Object.hasOwn(navigationActions,action)){
        event.preventDefault();
        if(!event.repeat)controlShortcut(action,event);
      }
    });
  }
}
bindZoomWheel(root,()=>({x:width,y:height}),zoomBy,lifetime.signal);
const webkitZoom=webkitPinch(canvas,navigatingLocked,zoomInput,lifetime.signal);
listen(viewport,"wheel",event=>{
  if(event.target!==canvas&&!(event.target instanceof Element&&event.target.closest(".canvas-code-copies .code-copy,.topic-quick-add,.element-note-bubble,.mc-widget,.board-search-marks")))return;
  event.preventDefault();
  if(navigatingLocked()||webkitZoom())return;
  const point=local(event);
  if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!space&&!textOverlay.active&&editor.tool==="select"&&event.target===canvas){
    const scroll=fileScrollAt(point);
    if(scroll){
      const intent=wheelIntent(event,{x:width,y:scroll.entry.box.height*editor.camera.zoom},"pan");
      if(intent?.delta.y){filesOnCanvas.wheel(scroll,intent.delta.y/editor.camera.zoom);rememberPastePointer(event,point);return;}
    }
  }
  const intent=wheelIntent(event,{x:width,y:height},wheelPrefs.mode);
  if(intent){
    if(!intent.zoom&&!textOverlay.inComposition)textOverlay.finishOutside(canvas);
    if(intent.zoom)zoomInput(point,wheelZoomFactor(intent.delta.y));
    else{zoomMotion.cancel();editor.wheel(point,intent.delta,false);}
  }
  rememberPastePointer(event,point);
},{passive:false});
listen(window,"beforeunload",event=>{
  if(menuDrop)dismissArrange();
  if(desktopFiles||obsidian)return;
  if(recovery)checkpointClocks();
  if(elementNoteDirty()){event.preventDefault();event.returnValue="";return;}
  if(recovery?.protectExit())return;
  if((editor.dirty&&editor.history.revision>0)||textOverlay.active||recovery?.pending){event.preventDefault();event.returnValue="";}
});
function hasContact(){
  return Boolean(filesOnCanvas.drag||editor.busy||ink.drawing||rightPress||paths.pointer||flow.pointer||textPointer||mind.pointer||outlineEditor.dragging);
}
function interruptCanvas(forget:boolean){
  nudge=undefined;
  summaries.cancelPointer();
  endPropertyPress();
  stickers.hidePreview();
  zoomMotion.cancel();
  filesOnCanvas.drag=undefined;
  endRightPan();outlineEditor.cancelDrag();
  taskLinks.cancel();touchMenuPress=undefined;nodeTap=undefined;textPointer=undefined;pendingPreview=undefined;
  paths.cancelPointer();flow.cancelPointer();mind.cancelPointer();
  applyInkActions(ink.interrupt(forget));editor.resetPointers();
  updateChrome();invalidate();
}
function pauseImagePlayback(){
  inkHover=undefined;
  windowFocused=false;animations.suspend();animationDamage=undefined;
}
function resumeImagePlayback(){
  windowFocused=document.hasFocus();
  if(vault.hasAnimations)invalidate();
}
listen(window,"focus",resumeImagePlayback);
listen(window,"pageshow",()=>{resumeImagePlayback();timers?.suspend(viewportPaused);});
listen(window,"pagehide",()=>{
  pauseImagePlayback();interruptCanvas(true);if(menuDrop)dismissArrange();
  if(recovery&&!recovery.pending)checkpointClocks();
  recovery?.protectExit();
});
listen(window,"blur",()=>{
  soundPlayer.stop();
  pauseImagePlayback();
  if(!desktopFiles&&!recovery&&!textOverlay.inComposition)textOverlay.finishOutside(null);
  const focused=document.activeElement as HTMLInputElement|null;
  const choosingColor=focused?.type==="color"&&(inspector.contains(focused)||mindPanel.contains(focused));
  if(!choosingColor)resetInspectorForCanvas();
  space=false;interruptCanvas(true);
  if(android)recovery?.protectExit();
});
function updateViewportVisibility(paused:boolean){
  viewport.toggleAttribute("data-viewport-paused",paused);
  if(paused===viewportPaused)return;
  viewportPaused=paused;
  if(watchProject)syncProjectWatch();
  timers?.suspend(paused);
  if(paused){animations.suspend();animationDamage=undefined;}
  frameDebug?.meter.setPaused(paused);
  if(!paused){invalidate();return;}
  soundPlayer.stop();
  endRightPan();
  clearTimeout(cameraSettle);cameraSettle=undefined;movingFiles=false;
  clearTimeout(cameraTrim);cameraTrim=undefined;motionCost.reset();previewWarmup.cancel();
  imageCache.cancelPending();filesOnCanvas.suspend();cameraRaster.clear();clearInteractionRaster();
  pendingPreview=undefined;zoomMotion.cancel();motion.clear();scenePatchDirty=true;
  outlineEditor.cancelDrag();
  frameDebug?.trace.pause();
  if(menuDrop)dismissArrange();
  if(!desktopFiles&&!recovery&&!textOverlay.inComposition)textOverlay.finishOutside(null);
  resetInspectorForCanvas();space=false;interruptCanvas(true);
}
observeViewportVisibility(updateViewportVisibility,lifetime.signal);
document.addEventListener("freeze",()=>recovery?.protectExit(),{signal:lifetime.signal});
listen(document,"visibilitychange",()=>{
  if(!document.hidden)return;
  if(recovery)checkpointClocks();
  recovery?.protectExit();
  void original?.flush();
  if(desktopAutosave&&!saving&&!reopening&&!closingDesktop)void desktopAutosave.flush();
});
function ignoreShortcut(target:EventTarget|null){
  return target instanceof Element&&(target===searchClear||Boolean(target.closest("input,textarea,select"))||
    (target as HTMLElement).isContentEditable);
}
function mindHistoryControl(target:EventTarget|null){
  return target instanceof Element&&target.matches('button,select,input[type="radio"],input[type="range"]')&&
    target.closest("#mind-quick-panel,#mind-tools,.mind-style")&&editor.selection&&getMap(editor,editor.selection);
}
function keyboardLayer(target:EventTarget|null):HTMLElement|undefined{
  const row=target instanceof Element?target.closest<HTMLElement>(".layer"):null;
  if(row?.dataset.id&&row.parentElement===layers&&layerRows.has(row.dataset.id)&&editor.isInEditingScope(row.dataset.id))return row;
}
function typeIntoSelection(first?:string){
  if(typingBlocked()||
    editor.selectedIds.length!==1||!editor.selection||editor.selectionLocked||editor.isHidden(editor.selection))return false;
  const item=editor.doc.objects[editor.selection];
  if(isComponentOrGantt(item))return false;
  if(item.kind==="table"){if(!tables.startEdit())return false;}
  else if(item.kind==="shape")startFlowLabel(item);
  else if(item.kind==="mindmap"){
    if((editor.selectedTopics.get(item.id)?.size??0)>1)return false;
    if(!mind.selected)enterMind(focusedMapTopic(item)??{mapId:item.id,topicId:item.rootId});
    requestTopic();
  }else if(item.kind==="text")startText(item);
  else return false;
  return textOverlay.beginTyping(first);

  function typingBlocked(){
    return editor.readOnly||reopening||textOverlay.active||!arrangeMenu.hidden||editor.tool!=="select"||editor.busy||space||
      paths.mode||inkArmed||textArmed||mind.armed||mind.pointer||flow.working||flow.mode&&flow.mode!=="connect";
  }
}
listen(canvas,"compositionstart",()=>{if(!boardFind?.active)typeIntoSelection();});
function keyboardScope():ShortcutScope{
  if(paths.mode)return keyScope.path;
  if(mind.active||mind.armed)return keyScope.mind;
  if(tables.range)return keyScope.cells;
  if(editor.selectedIds.length>1||editor.selectedGroup)return keyScope.multiple;
  const item=editor.selection&&editor.doc.objects[editor.selection];
  if(item&&item.kind==="shape"&&!isCard(item)&&!isComponentOrGantt(item))return keyScope.shape;
  if(item&&item.kind==="attachment")return keyScope.attachment;
  return keyScope.canvas;
}
function controlShortcut(id:string,event:KeyboardEvent){
  if(!ui.control(id).read().disabled)ui.dispatch(id,"click",event);
}
function editCaption(item:BoardObject){
    if(isChart(item))expandChart(item);
  else if(item.kind==="timer")timers?.activate(item,"edit");
  else if(item.kind==="calendar")openCalendarDay(item.id);
  else if(item.kind==="section")editSection(item);
  else if(item.kind==="shape")startFlowLabel(item);
  else if(item.kind==="text")startText(item);
  else if(item.kind==="connector")formatBar.openObjectSection("label");
}
function selectionShortcut(action:string,event:KeyboardEvent){
  if(webJoin&&webGuestBlocked(action))return;
  const item=editor.selectedIds.length===1&&editor.selection?editor.doc.objects[editor.selection]:undefined;
  if(dispatchWorkspaceShortcut())return;
  if(action.startsWith("format-")){formatBar.formatShortcut(action);return;}
  if(changeMapLayout())return;
  if(useDrawingShortcut())return;
  if(useTableShortcut())return;
  if(useImageShortcut())return;
  if(useConnectorShortcut())return;
  dispatchObjectShortcut();

  function dispatchWorkspaceShortcut():boolean{
    switch(action){
      case "board-notes":openBoardNotes();return true;
      case "layout-downstream":if(!editor.selectionLocked)previewDownstream(canvas);return true;
      case "add-node":case "picture-node":case "add-text":case "add-section":{
        const screen=pastePointer?.generation===editor.generation?pastePointer.point:{x:unobstructedCenter(),y:height/2};
        const point=screenToWorld(screen,editor.camera);
        activateSelectionTool();
        if(action==="add-node")placeProcess(point);
        else if(action==="picture-node")openPicturePicker({kind:"new-node",at:point});
        else if(action==="add-text")placeCard("sticky",point,"transparent");
        else placeSection(placementBox("section",screen,editor.camera,undefined,editor.activeGrid));
        return true;
      }
      case "settings":
        openSettings();
        return true;
      case "theme-toggle":chooseTheme(interfaceTheme==="dark"?"light":"dark");return true;
      case "theme-system":chooseTheme(themePreference==="system"?interfaceTheme:"system");return true;
      case "outline-toggle":outlineEditor.open();return true;
      case "copy-board-markdown":copyBoardMarkdown();return true;
      case "copy-markdown":if(item)void copyAsMarkdown(item.id,mind.selected?.topicId);return true;
    }
    if(dispatchLayoutShortcut())return true;
    function dispatchLayoutShortcut(){
      switch(action){
        case "layout":{
          updateScene();const result=layoutSelectedFlow(editor,projector);
          clipboardStatus(result.message,true);return true;
        }
        case "wrap-section":if(!selectionToolsPaused)wrapSelectionInSection();return true;
        case "select-section-contents":if(item?.kind==="section")selectSectionContents(item);return true;
        case "topic-align-left":case "topic-align-center":case "topic-align-right":
          alignDesktopTopics(editor,singleTopicSelection(),action);return true;
        case "mind-whole":if(item?.kind==="mindmap"){exitMind();editor.select(item.id);}return true;
        case "mind-before":if(mind.selected)requestTopic("sibling-before");return true;
        case "mind-complete":{
          const ref=mind.selected;
          if(ref&&item?.kind==="mindmap"&&!editor.selectionLocked){
            const topic=item.topics[ref.topicId];
            if(topic&&(!desktop||topic.id!==item.rootId))changeTopicCompletion(ref,topicCompletionAction(item,topic).complete);
          }
          return true;
        }
        case "window-close":void requestDesktopClose();return true;
      }
      return false;
    }
    return false;
  }

  function changeMapLayout():boolean{
    if(action.startsWith("map-")||action.startsWith("branch-layout-")){
      if(item?.kind!=="mindmap"||editor.selectionLocked||editor.isHidden(item.id)||selectionToolsPaused)return true;
      const ref=singleTopicSelection();
      if(desktop&&(action.startsWith("map-")?localSelection():!ref||ref.topicId===item.rootId||!item.topics[ref.topicId].childIds.length))return true;
      const next=action.startsWith("branch-layout-")?
        ref&&withBranchLayout(item,ref.topicId,action==="branch-layout-inherit"?undefined:action.slice(14)):
        action.startsWith("map-layout-")?withMindStyle(item,action.slice(11) as MindMap["layout"],item.theme):
        action.startsWith("map-theme-")?withMindStyle(item,item.layout,action.slice(10)):
        withMindStyle(item,item.layout,item.theme,{skin:action.slice(9) as MindMap["skin"]});
      if(next&&next!==item)editor.commitEdit({label:"修改脑图布局或样式",patches:[{op:"putObject",value:next}]},editor.generation);
      return true;
    }
    return false;
  }

  function useDrawingShortcut():boolean{
    if(action.startsWith("ink-")||action.startsWith("paper-")||action.startsWith("connect-")){
      if(action.startsWith("ink-")&&!inkArmed)setInkMode(true);
      if(action.startsWith("paper-")&&cardArmed!=="sticky")armText(true,"sticky");
      if(action.startsWith("connect-")&&flow.mode!=="connect")setFlowMode("connect");
      controlShortcut(action,event);return true;
    }
    return false;
  }

  function useTableShortcut():boolean{
    if(action.startsWith("row-")||action.startsWith("col-")||action.startsWith("table-")){
      if(!tables.table||editor.selectionLocked||!wholePathMode())return true;
      if(desktop&&!action.startsWith("table-")&&!action.endsWith("-select")&&tables.axis!==action.split("-")[0])return true;
      const commands=action.startsWith("table-")?tables.rangeCommands(tables.table):
        tables.axisCommands(tables.table,action.startsWith("row-")?"row":"col");
      const command=commands.find(c=>c.id===action.slice(action.indexOf("-")+1));
      if(command&&!command.disabled)command.run();
      return true;
    }
    return false;
  }

  function useImageShortcut():boolean{
    if(action.startsWith("image-")){
      if(item?.kind!=="image"||editor.selectionLocked)return true;
      if(action==="image-ratio")imageOptions?.toggleRatio();
      if(action==="image-restore")imageOptions?.restoreRatio();
      if(action==="image-shadow")imageOptions?.toggleShadow();
      if(action==="image-rotate")imageOptions?.rotate();
      return true;
    }
    return false;
  }

  function useConnectorShortcut():boolean{
    if(action.startsWith("detach-")||action.startsWith("rebind-")||action==="add-waypoint"){
      if(desktop&&flow.selectedWaypoint)return true;
      if(item?.kind!=="connector"||editor.selectionLocked)return true;
      const field=action.endsWith("from")?"from":"to";
      if(action==="add-waypoint"){if(item.routing!=="straight")addWaypoint(editor,item.id);}
      else if(action.startsWith("detach-"))detachConnectorEnd(editor,item.id,field);
      else{
        setFlowMode("connect");
        if(flow.beginRebind(item.id,field)){dismissCanvasPanel();updateChrome();invalidate();}
      }
      return true;
    }
    return false;
  }

  function dispatchObjectShortcut(){
    switch(action){
      case "path-edit":if(item?.kind==="path"&&!editor.selectionLocked&&wholePathMode())beginPathMode(item);return;
      case "node-image":if(item?.kind==="shape"&&!editor.selectionLocked)openPicturePicker({kind:"node",id:item.id});return;
      case "remove-node-image":if(item?.kind==="shape"&&item.assetId&&!editor.selectionLocked)removeNodePicture(item.id);return;
      case "convert-text":{
        const target=textConversionTarget(item);
        if(item&&target&&!editor.selectionLocked)convertTextObject(item.id,target);
        return;
      }
      case "convert-markdown":
        if(item&&!editor.selectionLocked&&(item.kind==="mindmap"||isCard(item)&&item.content.kind==="markdown"))
          convertMarkdownObject(item.id,item.kind==="mindmap"?"markdown":"mindmap");
        return;
      default:controlShortcut(action,event);
    }
  }
}
const nativeClipboardKeys:Record<string,string>={c:"copy",x:"cut",v:"paste"};
let panCode="";
function handleBoardSearchKey(event:KeyboardEvent,onCanvas:boolean){
  if(boardFind?.active){
    // The search field owns text input and composition, including native actions.
    if(event.defaultPrevented||event.isComposing||event.keyCode===229||inBoardSearch(event.target))return true;
    if(event.key==="Escape"){event.preventDefault();boardFind.cancel();}
    else if(shortcuts().match(event)==="board-find"){event.preventDefault();boardFind.open();}
    else if(onCanvas)event.preventDefault();
    return true;
  }
  if(!onCanvas||!ui.boardSearchReturn.read())return false;
  if(event.key==="Enter"&&event.repeat){event.preventDefault();return true;}
  if(!["Control","Shift","Alt","Meta","Tab"].includes(event.key))boardFind?.dismiss();
  return false;
}
listen(document,"keydown",event=>{
  // A handler can consume a key while leaving the native browser action intact.
  const onCanvas=event.target===canvas;
  if(handleBoardSearchKey(event,onCanvas))return;
  if(ignoreEditorKey()||handleCanvasInput()||handleFocusedControl())return;
  const inOutline=inOutlineEditor(event.target);
  const action=shortcuts().match(event,onCanvas?keyboardScope():inOutline?keyScope.outline:keyScope.canvas);
  if(handleWorkspaceKey()||handleZenAndInspector())return;
  const row=onCanvas?undefined:keyboardLayer(event.target);
  if(guardEditingScope())return;
  const {cmd,plainCommand,native}=clipboardModifiers();
  if(handleHiddenLayer())return;
  const history=action==="undo"||action==="redo",panning=space||editor.tool==="hand"&&!textArmed;
  const cancel=action==="cancel"||action==="mind-done"||action==="path-cancel";
  const tool=action?.startsWith("tool-")||action?.startsWith("shape-");
  if(handleInteractionKey()||handleLocalSelectionKey())return;
  const selectionTarget=targetsSelection();
  function targetsSelection(){return onCanvas||Boolean(row?.dataset.id&&editor.selectedIds.includes(row.dataset.id));}
  if(handleLockAndGroup()||handleArrangeKey()||handleDocumentKey())return;
  if(!action){handleTextKey();return;}
  if(handleClipboardKey()||handleMindPropertiesKey())return;
  dispatchCanvasKey(action);

  function clipboardModifiers(){
    const cmd=event.ctrlKey||event.metaKey,plainCommand=cmd&&!event.altKey&&!event.shiftKey;
    const native=plainCommand&&event.key.length===1?nativeClipboardKeys[event.key.toLowerCase()]:undefined;
    return {cmd,plainCommand,native};
  }

  function handleInteractionKey(){
    return handleDrawingKey()||handlePathMode()||handleDragKey()||handleTransformKey()||guardPanAndInk();
  }

  function handleLocalSelectionKey(){
    return handleCellKey()||handleDetailKey()||handleWaypointKey()||handleContextKey()||handleSelectAll();
  }

  function dispatchCanvasKey(action:string){
    if(onCanvas&&!flow.working){
      if(handleTopicNavigation(action)||handleMindEditing(action)||handleObjectKey(action))return;
    }
    if(handlePanOrCancel(action)||handleDeleteOrMove(action))return;
    event.preventDefault();
    if(event.repeat||lockControlsBusy()||closingDesktop)return;
    if(action==="tool-text"){controlShortcut(action,event);return;}
    if(action==="mind-child"||action==="mind-sibling"||action==="mind-edit"||action==="edit")return;
    if(tool||!flow.working)selectionShortcut(action,event);
  }

  function ignoreEditorKey():boolean{
    if(ui.printSource.read()||ui.shortcutDialog.read()||ui.latexDialog.read()||ui.dockDialog.read()||ui.pngSource.read()||desktopFileCenter?.open||notesDialog.open)return true;
    if(event.defaultPrevented||textOverlay.active||!arrangeMenu.hidden)return true;
    return false;
  }

  function handleCanvasInput():boolean{
    if(onCanvas&&summaries.key(event)){event.preventDefault();return true;}
    if(onCanvas&&stickers.visible&&!event.isComposing&&event.keyCode!==229&&
      (event.key==="Escape"||shortcuts().match(event)==="cancel")&&!event.repeat&&stickers.cancel()){
      event.preventDefault();return true;
    }
    if(onCanvas&&mind.pointer?.timeline){
      if(event.key==="Escape"||shortcuts().match(event)==="cancel")interruptCanvas(false);
      event.preventDefault();return true;
    }
    if(onCanvas&&(event.key==="Process"||event.key==="Dead"||event.keyCode===229&&(event.key==="Unidentified"||isTextKey(event.key)))){
      // Focus the field before the IME delivers its first character. Leave the event to the IME.
      typeIntoSelection();return true;
    }
    if(event.isComposing||event.keyCode===229||event.getModifierState?.("AltGraph"))return true;
    return false;
  }

  function handleFocusedControl():boolean{
    if(!onCanvas&&mindHistoryControl(event.target)){
      const entry=shortcuts().match(event);
      if(entry==="undo"||entry==="redo"){event.preventDefault();changeHistory(entry==="redo");return true;}
    }
    if(!onCanvas&&event.target instanceof Element&&event.target.closest(".mc-widget")&&
      !event.target.matches('textarea,input:not([type=checkbox],[type=radio],[type=range],[type=color])')){
      const action=shortcuts().match(event);
      if(action==="undo"||action==="redo"){event.preventDefault();changeHistory(action==="redo");}
      return true;
    }
    if(!onCanvas&&ignoreShortcut(event.target))return true;
    return false;
  }

  function handleWorkspaceKey():boolean{
    if(webJoin&&action&&webGuestBlocked(action)){event.preventDefault();return true;}
    if(action==="board-find"&&!inOutline&&!outlineEditor.active){
      event.preventDefault();
      if(!event.repeat)boardFind?.open();
      return true;
    }
    if(action&&lite()&&!liteCommand(action)){
      if(onCanvas){event.preventDefault();if(!event.repeat)proHint();}
      return true;
    }
    if(!action||!["fullscreen","zen-mode","desktop-always-on-top","shortcut-settings"].includes(action))return false;
    if(!onCanvas&&!inOutline&&!isWorkspaceAccelerator(event))return true;
    if(document.querySelector("dialog[open]")||action!=="zen-mode"&&openHeaderPopover()||action==="fullscreen"&&!toggleFullscreen)return true;
    event.preventDefault();
    if(event.repeat||lockControlsBusy()||closingDesktop)return true;
    if(action==="shortcut-settings")ui.shortcutDialog.set(true);
    else controlShortcut(action,event);
    return true;
  }

  function handleZenAndInspector():boolean{
    if(zen&&event.key==="Escape"&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){
      if(zenProperties){event.preventDefault();closeMindPanel();return true;}
      if(event.target instanceof Element&&event.target.closest("#zen-toolbar")){
        event.preventDefault();
        if(!event.repeat)leaveZenView();
        return true;
      }
    }
    if(zen&&(action==="outline-toggle"||action==="toggle-layers"||action==="settings"&&!desktop||action==="tool-interactions")){
      event.preventDefault();return true;
    }
    if(event.key==="Escape"&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&event.target instanceof Element&&
      resetInspectorForCanvas()){event.preventDefault();return true;}
    return false;
  }

  function guardEditingScope():boolean{
    if(editor.readOnly&&(onCanvas||row)&&action&&!Object.hasOwn(navigationActions,action)&&
      !["pan","cancel","save","copy","copy-markdown","copy-board-markdown","settings","theme-toggle","theme-system",
        "desktop-share","desktop-file","desktop-save-as","desktop-export","project-print","window-close","toggle-layers",
        "desktop-open","project-new","project-open","layer-locate","layer-newer","layer-older"].includes(action)&&
      !action.startsWith("project-export")){
      event.preventDefault();return true;
    }
    if(!onCanvas&&!row){
      if(elementNoteBubbles.owns(event.target)){
        const action=shortcuts().match(event);
        if(action==="undo"||action==="redo"){event.preventDefault();changeHistory(action==="redo");}
      }
      return true;
    }
    return false;
  }

  function handleHiddenLayer():boolean{
    // A reassigned Ctrl+C/X/V must not also dispatch a trusted clipboard event.
    if(onCanvas&&native&&native!==action)event.preventDefault();
    if(row?.dataset.id&&editor.isHidden(row.dataset.id)){
      if(action==="context-menu"){
        const rect=row.getBoundingClientRect();
        if(openArrange(row.dataset.id,{x:rect.left+20,y:rect.top+20},row))event.preventDefault();
      }
      return true;
    }
    return false;
  }

  function handleDrawingKey():boolean{
    if(ink.drawing){
      if(cancel)applyInkActions(ink.interrupt());
      if(action)event.preventDefault();
      return true;
    }
    const timer=cancel&&onCanvas?timers?.state.read():undefined;
    if(timer?.round?.phase==="stopping"){
      event.preventDefault();timer.activate("cancel");return true;
    }
    if(cancel&&onCanvas&&editor.navigating){
      event.preventDefault();interruptCanvas(false);return true;
    }
    return false;
  }

  function handlePathEdit():boolean{
    if(action==="path-cancel"){event.preventDefault();if(!event.repeat)cancelPathStep();return true;}
    if(paths.polygon&&(action==="undo"||event.key==="Backspace")){
      event.preventDefault();paths.undoPolygonPoint();refreshPath();return true;
    }
    if(action==="delete"&&paths.vertex!==undefined){
      event.preventDefault();if(!event.repeat&&paths.removeVertex())refreshPath();return true;
    }
    if(action==="path-finish"){
      event.preventDefault();
      if(!event.repeat){if(paths.inserting){paths.insertMidpoint();refreshPath();}else endPath(false);}
      return true;
    }
    if(action==="path-insert"||action==="path-convert"||action==="path-close"){
      event.preventDefault();
      if(!event.repeat&&!ui.control(action).read().hidden)controlShortcut(action,event);
      return true;
    }
    return false;
  }

  function handlePathMode():boolean{
    if(paths.mode&&onCanvas){
      if(handlePathEdit())return true;
      if(paths.mode==="anchors"&&history){
        event.preventDefault();if(!event.repeat)changeHistory(action==="redo");return true;
      }
      if(tool&&!event.repeat&&!paths.pointer){paths.cancel();refreshPath();}
      else{
        if(action||cmd||event.key==="Tab"||event.key===" "||event.key.startsWith("Arrow"))event.preventDefault();
        if(action==="save"&&!event.repeat)void save();
        return true;
      }
    }
    return false;
  }

  function handleDragKey():boolean{
    if((editor.draggingObjects||editor.resizingObject)&&onCanvas){
      if(event.key==="Alt"&&!cmd){flushPointerPreview();editor.setMoveBypass(bypassAlignment(event));event.preventDefault();return true;}
      if(event.key==="Shift"&&!cmd&&editor.draggingObjects){flushPointerPreview();editor.setMoveCenterSnap(true);event.preventDefault();return true;}
      if(cancel){
        nodeTap=undefined;const ids=[...editor.pointers.keys()];
        mind.cancelPointer();editor.cancel();for(const id of ids)releasePathPointer(id);
        event.preventDefault();return true;
      }
    }
    return false;
  }

  function handleTransformKey():boolean{
    if(editor.transforming){
      const canRead=editor.pathTransforming||editor.resizingText;
      if(canRead&&action==="copy"&&native==="copy")return true;
      if(canRead&&action==="save"){event.preventDefault();if(!event.repeat)void save();return true;}
      if(event.key==="Shift")editor.setRotationSnap(true);
      else if(cancel){
        const ids=canRead||editor.groupTransform?[...editor.pointers.keys()]:[];
        editor.cancel();for(const id of ids)releasePathPointer(id);
      }
      if(action)event.preventDefault();
      return true;
    }
    return false;
  }

  function guardPanAndInk():boolean{
    if(cancel&&inkArmed){setInkMode(false);event.preventDefault();return true;}
    if(onCanvas&&panning&&(action==="edit"||action==="delete"||action==="enter"||action==="downstream"||
      action==="mind-child"||action==="mind-sibling"||action==="mind-edit"||action?.startsWith("topic-")||
      action?.startsWith("move-")||action?.startsWith("jump-")||event.key==="Tab"||event.key==="Enter")){
      if(event.key!=="Tab"||space)event.preventDefault();
      return true;
    }
    return false;
  }

  function handleCellKey():boolean{
    if(onCanvas&&!editor.busy&&!reopening&&wholePathMode()&&tables.table&&!editor.selectionLocked){
      const range=tables.range;
      if(range&&cancel){event.preventDefault();tables.select();return true;}
      if(range&&action==="delete"){event.preventDefault();if(!event.repeat)tables.clearCells();return true;}
      if(range&&(action?.startsWith("cell-")||action?.startsWith("extend-"))){
        const tab=action==="cell-next"||action==="cell-previous";
        event.preventDefault();tables.navigate(tab?"Tab":"Arrow"+action.split("-")[1],
          action==="cell-previous"||action.startsWith("extend-"),action.endsWith("-edge"));return true;
      }
      if(action==="edit"){event.preventDefault();if(!event.repeat)tables.startEdit();return true;}
      // In a range a plain printable key starts typing, including default tool letters.
      if(range&&!cmd&&!event.altKey&&isTextKey(event.key)&&(!action||!shortcuts().changed(action))&&typeIntoSelection(event.key)){
        event.preventDefault();return true;
      }
    }
    return false;
  }

  function handleDetailKey():boolean{
    if(onCanvas&&desktopProperties?.detail){
      if(cancel){event.preventDefault();desktopProperties.leaveDetail();return true;}
      if(action==="delete"||action?.startsWith("move-")||action?.startsWith("jump-")||action==="cut"||action==="copy"||action==="paste"){
        event.preventDefault();return true;
      }
    }
    if(onCanvas&&ganttSelection.current){
      if(cancel){event.preventDefault();selectGanttChart();return true;}
      if(action==="edit"){event.preventDefault();const chart=editor.doc.objects[editor.selection!];if(!event.repeat&&isChart(chart))expandChart(chart);return true;}
      if(action==="delete"||action==="cut"||action==="copy"||action==="paste"||action?.startsWith("move-")||action?.startsWith("jump-")){
        event.preventDefault();return true;
      }
    }
    return false;
  }

  function handleWaypointKey():boolean{
    if(onCanvas&&flow.selectedWaypoint){
      if(action?.startsWith("move-")||action?.startsWith("jump-")){
        event.preventDefault();
        const {line,index}=flow.selectedWaypoint,p=line.waypoints[index];
        const direction=action.slice(5),n=action.startsWith("jump-")?10:1;
        if(!lockControlsBusy()&&setWaypoint(editor,line.id,index,{
          x:p.x+(direction==="Left"?-n:direction==="Right"?n:0),y:p.y+(direction==="Up"?-n:direction==="Down"?n:0),
        }))flow.selectWaypoint(line.id,index);
        updateChrome();invalidate();return true;
      }
      if(cancel){
        const pointerId=flow.pointer?.id;
        flow.cancel();releasePathPointer(pointerId);updateChrome();invalidate();event.preventDefault();return true;
      }
      if(action==="delete"){
        event.preventDefault();
        if(!event.repeat&&!lockControlsBusy())flow.removeSelectedWaypoint();
        return true;
      }
    }
    return false;
  }

  function handleContextKey():boolean{
    if(action==="context-menu"){
      const rect=(row??canvas).getBoundingClientRect();
      const id=row?.dataset.id??editor.selection;
      const point=id?{x:rect.left+20,y:rect.top+20}:{x:rect.left+rect.width/2,y:rect.top+rect.height/2};
      const topic=onCanvas?singleTopicSelection():undefined;
      if(topic&&openTopicMenu(topic,point,"control")){event.preventDefault();return true;}
      if(openArrange(id,point,row??canvas,onCanvas?flow.selectedWaypoint?.index:undefined,"control"))event.preventDefault();
      return true;
    }
    return false;
  }

  function handleSelectAll():boolean{
    if(action==="select-all"){
      if(onCanvas&&tables.range&&wholePathMode()&&!editor.busy){event.preventDefault();if(!event.repeat)tables.select();return true;}
      if(row&&composingLayerSearch)return true;
      event.preventDefault();
      if(event.repeat||editor.busy||reopening||row&&(paths.mode||flow.working||mind.pointer||textPointer))return true;
      selectBoardObjects();return true;
    }
    return false;
  }

  function handleLockAndGroup():boolean{
    if(selectionTarget&&(action==="lock"||action==="unlock-all")){
      event.preventDefault();
      if(!event.repeat&&!panning&&!flow.working&&!textArmed&&!inkArmed&&!mind.armed){
        if(action==="unlock-all")changeObjectLocks(false,true);
        else if(!tables.range&&!editor.selectedTopics.size)changeObjectLocks(editor.lockedSelectionCount!==editor.selectedIds.length);
      }
      return true;
    }
    if(selectionTarget&&(action==="group"||action==="ungroup")){
      event.preventDefault();
      if(!event.repeat&&!editor.busy){
        if(availableGroupActions().includes(action))invokeGroup(action);
        else if(editor.selectionLocked)clipboardStatus(tr("请先解锁所选对象。"),true);
        else if(action==="group")clipboardStatus(editor.selectedTopics.size?tr("请选中整张脑图后再分组。"):
          tr("请选择至少两个完整对象。区域框和只有一端在选区内的绑定线不能加入分组。"),true);
        else clipboardStatus(tr("请选中要取消的分组。"),true);
      }
      return true;
    }
    return false;
  }

  function handleArrangeKey():boolean{
    if(onCanvas&&!editor.busy){
      if(action==="enter"&&!event.repeat&&editor.selectedGroup&&invokeGroup("enter")){event.preventDefault();return true;}
      if(cancel&&!event.repeat&&!multiSelect&&editor.editingGroup&&!flow.mode&&!flow.working&&invokeGroup("leave")){event.preventDefault();return true;}
    }
    if(isArrangeCommand(action)){
      if(desktop&&localSelection()||!selectionTarget||onCanvas&&mind.active&&!layerArrangeGroup.some(([command])=>command===action)||
        reopening||flow.working||mind.pointer||textPointer||!canArrange(editor,action))return true;
      event.preventDefault();
      if(!event.repeat)arrangeSelection(editor,action);
      return true;
    }
    return false;
  }

  function handleDocumentKey():boolean{
    if(action==="save"){event.preventDefault();if(!event.repeat)void save();return true;}
    if(action==="duplicate"&&onCanvas){
      event.preventDefault();
      if(!event.repeat&&editor.selectedIds.length&&canvasClipboardReady())duplicateSelection();
      return true;
    }
    if(history){
      event.preventDefault();changeHistory(action==="redo");return true;
    }
    if(row&&action==="delete"){
      if(desktop&&localSelection()){event.preventDefault();return true;}
      if(selectionTarget&&!reopening&&!flow.working&&!mind.pointer&&!textPointer&&!editor.busy){
        event.preventDefault();if(!event.repeat)deleteBoardSelection(editor);
      }
      return true;
    }
    if(row&&!cancel)return true;
    return false;
  }

  function handleTextKey():boolean{
    if(!action){
      if(cmd||event.altKey){
        if(plainCommand&&event.key.toLowerCase()==="s")event.preventDefault();
        return true;
      }
      if(onCanvas&&isTextKey(event.key)&&typeIntoSelection(event.key))event.preventDefault();
      return true;
    }
    return false;
  }

  function handleClipboardKey():boolean{
    if(action==="copy"||action==="cut"||action==="paste"){
      if(nativeWrite&&onCanvas&&event.isTrusted&&canvasClipboardReady(action==="copy")){
        event.preventDefault();
        if(!event.repeat)void desktopClipboard(action);
        return true;
      }
      if(action===native){
        // Do not let an empty synchronous copy event clear the clipboard while
        // the promised image formats are being encoded.
        if(event.isTrusted&&onCanvas&&!tables.range&&editor.selectedIds.length&&action==="copy"&&
          !android&&typeof navigator.clipboard?.write==="function"&&typeof ClipboardItem==="function"&&canvasClipboardReady(true)){
          event.preventDefault();
          if(!event.repeat)void copyCanvasSelection();
        }
        if(action==="paste"&&event.isTrusted&&onCanvas&&selectionClipboard.pending&&canvasClipboardReady()&&pastePendingSelection())
          event.preventDefault();
        return true; // Retain the trusted clipboard event and file paste.
      }
      event.preventDefault();if(!event.repeat)void desktopClipboard(action);return true;
    }
    return false;
  }

  function handleMindPropertiesKey(){
    if(action==="toggle-mind-properties"){
      if(!event.repeat&&(openMindPanel()||formatBar.focus()))event.preventDefault();
      return true;
    }
    return false;
  }

  function handleTopicNavigation(action:string):boolean{
    if(mind.selected&&(action==="outline-indent"||action==="outline-outdent"||action==="mind-parent"||action==="mind-root")){
      event.preventDefault();
      if(!panning&&!event.repeat&&!lockControlsBusy()){
        if(action==="mind-parent"||action==="mind-root")focusAncestor(mind.selected,action==="mind-root");
        else adjustTopicLevel(mind.selected,action==="outline-indent");
      }
      return true;
    }
    if(action==="mind-up"||action==="mind-down"){
      if(!panning&&mind.selected){
        event.preventDefault();
        const ref=mind.selected;
        if(reorderTopic(editor,ref,action==="mind-up"?-1:1))revealMindTopic(ref);
      }
      return true;
    }
    if(action.startsWith("topic-")&&!action.startsWith("topic-align-")){
      if(navigateTopic("arrow"+action.slice(6).toLowerCase()))event.preventDefault();
      return true;
    }
    return false;
  }

  function handleMindEditing(action:string):boolean{
    if(mind.active){
      if(action==="mind-child"){event.preventDefault();if(!event.repeat)requestTopic("child");return true;}
      if(action==="mind-sibling"){event.preventDefault();if(!event.repeat)requestTopic("sibling",true);return true;}
      if(action==="mind-edit"){event.preventDefault();if(!event.repeat)requestTopic();return true;}
      if(action==="delete"){event.preventDefault();if(!event.repeat)deleteFocusedTopic();return true;}
    }else if(action==="edit"&&editor.selectedIds.length===1&&editor.selection&&getMap(editor,editor.selection)){
      const map=getMap(editor,editor.selection)!;
      if((editor.selectedTopics.get(map.id)?.size??0)>1)return true;
      event.preventDefault();
      if(!event.repeat){enterMind(focusedMapTopic(map)??{mapId:map.id,topicId:map.rootId});requestTopic();}
      return true;
    }
    return false;
  }

  function handleDownstream(action:string,item:BoardObject|undefined):boolean{
      if(item?.kind==="shape"&&action==="downstream"&&!isCard(item)&&!isComponentOrGantt(item)){
        if(event.repeat){event.preventDefault();return true;}
        updateScene();
        const pointer=selectionPreferences.followPointer()&&pastePointer?.generation===editor.generation?pastePointer.point:undefined;
        const center=worldToScreen({x:item.at.x+item.width/2,y:item.at.y+item.height/2},editor.camera);
        const cursor=pointer&&Math.hypot(pointer.x-center.x,pointer.y-center.y)>1?screenToWorld(pointer,editor.camera):undefined;
        const line=addDownstream(editor,item,area=>projector.query(area).some(group=>!group.section&&objectById(editor.doc,group.id)?.kind!=="connector"),cursor);
        if(line){
          event.preventDefault();
          const node=editor.selection?objectById(editor.doc,editor.selection):undefined;
          if(node?.kind==="shape")revealCanvasBox(node);
          return true;
        }
        if(item.shape==="diamond")event.preventDefault();
        return true;
      }
    return false;
  }

  function handleObjectKey(action:string):boolean{
    if(!reopening&&!inkArmed&&!mind.active&&!mind.armed&&!editor.busy&&(!flow.mode||flow.mode==="connect")&&!textArmed&&!space&&editor.tool==="select"&&editor.selectedIds.length===1){
      const item=editor.selection?objectById(editor.doc,editor.selection):undefined;
      if(item?.kind==="attachment"&&action==="download-attachment"){
        event.preventDefault();if(!event.repeat)downloadAttachment(item.id);return true;
      }
      if(action==="edit"&&item){
        event.preventDefault();if(event.repeat||editor.selectionLocked)return true;
      if(isChart(item))expandChart(item);else editCaption(item);
        return true;
      }
      return handleDownstream(action,item);
    }
    return false;
  }

  function handlePanOrCancel(action:string):boolean{
    if(action==="pan"){
      if(!space&&!event.repeat){space=true;panCode=event.code||event.key;canvasCodeCopies.clear();updateChrome();invalidate();}
      event.preventDefault();return true;
    }
    if(cancel){
      event.preventDefault();
      if(multiSelect){editor.cancel();activateSelectionTool();return true;}
      if(nodeTap){nodeTap=undefined;editor.resetPointers();}
      if(textArmed)armText(false);
      else if(mind.pointer){mind.cancelPointer(true);refreshMind();}
      else if(mind.armed||mind.active)exitMind();
      else if(flow.paletteTool&&flow.working){flow.cancel();updateChrome();invalidate();}
      else if(flow.mode||flow.working||flow.paletteOpen)setFlowMode();
      else if(editor.busy)editor.cancel();
      else if(onCanvas&&event.key==="Escape"&&(zen||ui.control("fullscreen").read()["aria-pressed"])){
        if(!event.repeat)leaveZenView();
        return true;
      }else editor.select();
      dismissCanvasPanel();return true;
    }
    return false;
  }

  function handleDeleteOrMove(action:string):boolean{
    if(action==="delete"){
      const topic=singleTopicSelection();
      if(onCanvas&&desktop&&topic){event.preventDefault();if(!event.repeat)deleteFocusedTopic(topic);return true;}
      if(onCanvas&&!flow.working&&(event.repeat||deleteBoardSelection(editor)))event.preventDefault();
      return true;
    }
    if(action.startsWith("move-")||action.startsWith("jump-")){
      if(!editor.selectedIds.length||flow.working)return true;
      const direction=action.slice(5),n=action.startsWith("jump-")?10:1;
      if(navigateTopic("arrow"+direction.toLowerCase())){event.preventDefault();return true;}
      event.preventDefault();if(desktop&&localSelection())return true;
      if(!event.repeat||!nudge)nudge={};
      editor.moveSelection({x:direction==="Left"?-n:direction==="Right"?n:0,y:direction==="Up"?-n:direction==="Down"?n:0},nudge);
      return true;
    }
    return false;
  }
});
function releaseSpace(){if(space){space=false;updateChrome();invalidate();}}
// A tool or menu can retain focus for keyboard navigation. Keep the browser
// from selecting the entire workspace when no editor handled Ctrl/Command+A.
function nativeSelectAllField(target:EventTarget|null){
  return target instanceof HTMLElement&&(target.isContentEditable||target instanceof HTMLTextAreaElement||
    target instanceof HTMLInputElement&&["text","search","url","tel","email","password","number"].includes(target.type));
}
listen(window,"keydown",event=>{
  if(event.defaultPrevented||!(event.ctrlKey||event.metaKey)||event.shiftKey||event.altKey||
    event.key.toLowerCase()!=="a"||event.isComposing||event.keyCode===229||nativeSelectAllField(event.target))return;
  const target=event.target;
  if(target===document.body||target===document.documentElement||target instanceof Node&&root.contains(target))event.preventDefault();
});
listen(document,"keyup",event=>{
  nudge=undefined;
  if(space&&(event.code||event.key)===panCode)releaseSpace();
  if(event.key==="Alt"&&(editor.draggingObjects||editor.resizingObject)){flushPointerPreview();editor.setMoveBypass(false);}
  if(event.key==="Shift"){
    if(editor.draggingObjects){flushPointerPreview();editor.setMoveCenterSnap(false);}
    else if(editor.transforming)editor.setRotationSnap(false);
  }
});
listen(canvas,"blur",()=>{nudge=undefined;releaseSpace();});
function toggleMultiSelect(){
  if(lockControlsBusy()||textOverlay.active)return;
  const next=!multiSelect;
  activateSelectionTool();
  multiSelect=next;updateChrome();invalidate();canvas.focus({preventScroll:true});
}
ui.on("tool-multi","click",toggleMultiSelect);
function activateSelectionTool(){summaries.clear();setInkMode(false);exitMind();setFlowMode();armText(false);editor.setTool("select");}
function selectBoardObjects(){activateSelectionTool();editor.selectAll();}
function copyBoardMarkdown(){
  void copyMarkdown(()=>encodeBoardMarkdown(editor.doc,currentBoardTitle()),tr("已复制整张画布为 Markdown"),true);
}
function duplicateSelection(){
  if(lite()&&advancedSelection()){proHint();return;}
  if(desktop&&localSelection())return;
  try{if(duplicateClipboardSelection(editor,vault))clipboardStatus(tr("已复制一份所选对象"));}
  catch(error){clipboardFailure(tr("无法复制所选对象"),error,true);}
}
ui.on("tool-select","click",activateSelectionTool);
function activateHandTool(){setInkMode(false);exitMind();setFlowMode();armText(false);editor.setTool("hand");}
ui.on("tool-hand","click",activateHandTool);
ui.on("tool-connect","click",()=>setFlowMode(flow.mode==="connect"&&!flow.paletteTool?undefined:"connect"));
ui.on("connect-snap","click",()=>{
  flow.configure({snap:!flow.options.snap});updateChrome();invalidate();
});
bindShapeCommands();
function bindShapeCommands(){
  for(const [key,,values] of connectionMenus)for(const [value] of values)ui.on("connect-"+key+"-"+value,"click",()=>{
    flow.configure({[key]:value});updateChrome();invalidate();
  });
  for(const [key,,values] of connectionMenus)ui.on("connect-"+key,"change",event=>{
    const value=(event.target as HTMLSelectElement).value;
    if(values.some(([option])=>option===value))flow.configure({[key]:value});
    updateChrome();invalidate();
  });
  ui.on("tool-shapes","click",()=>{
    setFlowMode(flow.paletteOpen?undefined:"process");
    canvas.focus({preventScroll:true});
  });
  for(const id of ["tool-stickers","shape-stickers"])ui.on(id,"click",()=>{
    hidePopup(tableOptions);
    if(stickers.visible){stickers.close();return;}
    if(lockControlsBusy()||textOverlay.active)return;
    activateSelectionTool();stickers.show();
  });
  // Keep assigned shortcuts for the original six tools without putting them back on the flow palette.
  for(const mode of shapeModes)ui.on("shape-"+mode,"click",()=>{
    if((isBasicShape(mode)||mode==="solid"||mode==="dashed")&&(lite()||!editor.programmingEnabled))return;
    setFlowMode(mode);canvas.focus({preventScroll:true});
  });
  ui.on("shape-outline","click",()=>{
    if(lite()||!editor.programmingEnabled)return;
    flow.togglePattern();updateChrome();invalidate();canvas.focus({preventScroll:true});
  });
}
function setFlowMode(mode?:FlowMode,prototypeShape?:PrototypeShape){
  if(mode)stickers.dismiss();else stickers.setArmed();
  paths.cancel();
  if(mode){setInkMode(false);exitMind();armText(false);}
  flow.setMode(mode,prototypeShape);
  if(mode){editor.cancel();editor.setTool("select");}
  updateChrome();invalidate();
}
ui.on("tool-document","click",()=>{armText(cardArmed!=="markdown","markdown");canvas.focus({preventScroll:true});});
ui.on("tool-text","click",()=>{placement.choose("transparent");armText(true,"sticky");});
ui.on("tool-sticky","click",()=>{
  const fill=editor.creationStyles.sticky?.fill??defaultStickyFill;
  const active=cardArmed!=="sticky"||placement.color!==fill;
  if(active)placement.choose(fill);
  armText(active,"sticky");canvas.focus({preventScroll:true});
});
function placeGantt(box:{at:Point;width:number;height:number},drawn=false,board=false){
  if(reopening)return;
  const base={...(board?createBoardGantt(box.at):createGantt(box.at)),...box};
  const item=isGantt(base)&&!drawn?{...base,height:Math.round(base.width/initialGanttBox.width*
    chartHeight(Math.min(36,chartFor(editor,base).tasks.length)))}:base;
  activateSelectionTool();
  if(editor.commitEdit({label:"插入甘特图",patches:[{op:"putObject",value:item}]},editor.generation,[item.id])&&!drawn){
    const left=unobstructedLeft(),usable=unobstructedWidth()-left,zoom=Math.min(editor.camera.zoom,(usable-48)/item.width,(height-116)/item.height);
    if(zoom>0&&zoom<editor.camera.zoom){
      editor.setCamera({zoom,offset:{x:left+(usable-item.width*zoom)/2-item.at.x*zoom,y:(height-68-item.height*zoom)/2-item.at.y*zoom}});
    }else revealCanvasBox(item);
  }
  canvas.focus({preventScroll:true});
}
ui.on("tool-interactions","click",()=>openInteractions(true));
window.addEventListener("keydown",event=>{
  if(lite()||!editor.programmingEnabled||zen||event.key!=="F4"||event.altKey||event.metaKey||event.ctrlKey||event.isComposing||
     event.defaultPrevented||document.querySelector("dialog[open]")||lockControlsBusy())return;
  event.preventDefault();
  const id=editor.selection;
  openInteractions(false,"automation",id&&selectionGroupOf(editor.doc,id)||id);
},{signal:lifetime.signal});
// Keep the dock preference across boards and workbench reloads.
const componentDock=readComponentDock(panelUI);
restoreDockPreferences();
function restoreDockPreferences(){
  if(panelUI){
    let hidden=panelUI.hidden("components");
    viewport.addEventListener("desktop-panels-change",()=>{
      if(viewport.hasAttribute("data-panel-editing"))return;
      const next=panelUI.hidden("components");
      if(hidden&&!next&&componentDock.pinned&&!componentDrawer)openInteractions(false,"restore");
      hidden=next;
    },{signal:lifetime.signal});
  }
}
let dockSession:symbol|undefined;
let componentSession:symbol|undefined,checkedBoard:typeof editor.doc|undefined;
function attachComponents(change?:{added:readonly Id[];updated:readonly Id[]}){
  if(desktopEncrypted||securityBusy)return;
  const switched=dockSession!==editor.generation;
  if(switched){
    dockSession=editor.generation;
    checkedBoard=undefined;
  }
  if(componentSession===editor.generation||checkedBoard===editor.doc)return;
  checkedBoard=editor.doc;
  const has=(id:Id)=>{
    const c=editor.doc.objects[id]?.interaction;
    return editor.doc.schemaVersion>=9&&!!c&&c.kind!=="gantt"||
      isWeb(editor.doc.objects[id])&&!!editor.doc.automation?.nodes?.[id]?.program;
  };
  const needed=editor.programmingEnabled&&(editor.doc.schemaVersion>=9||editor.doc.automation?.nodes)&&
    (change&&!switched?change.added.some(has)||change.updated.some(has):editor.doc.order.some(has));
  // A workbench mounted by a previous project owns listeners, drafts and a
  // separate animation frame. Keep an open library, not an unused runtime.
  if(switched){
    if(!needed&&readRuntime&&!componentDrawer&&!viewport.querySelector("#component-shelf"))releaseComponents();
    if(componentDock.pinned&&!panelUI?.hidden("components"))openInteractions(false,"restore");
  }
  if(!needed)return;
  componentSession=editor.generation;
  openInteractions();
}
let componentLifetime=new AbortController();
let programmingPreference=editor.programmingEnabled;
function releaseComponents(){
  if(paths.polygon||flow.prototypeShape||isBasicShape(flow.shapeTool)||flow.freeDrawing&&flow.paletteTool)setFlowMode();
  componentLifetime.abort();
  componentLifetime=new AbortController();
  readRuntime=undefined;componentInspector=undefined;panelUI?.control();
  componentSession=undefined;
  nativeFaces=new Set();priorPaint=undefined;
}
function setProtectedBoard(value:boolean){
  if(value===desktopEncrypted)return;
  desktopEncrypted=value;
  announceBoard?.();
  if(value){pinPicker?.close();pins?.bind(undefined,true);}
  selectionClipboard.dispose();
  releaseComponents();
  dockSession=checkedBoard=undefined;
  editor.programmingEnabled=!value&&programmingPreference;
  ui.patch("programmable-controls",{disabled:value,"aria-checked":editor.programmingEnabled});
  ui.patch("desktop-share",{disabled:value});
  if(value){
    checkpointed=undefined;desktopNamingId=undefined;
    desktopAutomaticName=undefined;desktopAutoNamed=false;refreshThumbnail=false;
  }
}
lifetime.signal.addEventListener("abort",()=>componentLifetime.abort(),{once:true});
bindProgrammingPreference();
function bindProgrammingPreference(){
  if(obsidian){
    editor.programmingEnabled=false;
    ui.patch("programmable-controls",{disabled:true,"aria-checked":false});
  }else bindCanvasSwitch(ui,lifetime.signal,"programmable-controls",enabled=>{
    programmingPreference=enabled;
    if(desktopEncrypted){ui.patch("programmable-controls",{disabled:true,"aria-checked":false});return;}
    if(editor.programmingEnabled===enabled)return;
    releaseComponents();
    editor.programmingEnabled=enabled;
    todos?.refresh();
    dockSession=checkedBoard=undefined;
    attachComponents();syncMindPanel();invalidate();
  });
}
let todoDocument:typeof editor.doc|undefined;
function attachTodos(change?:{added:readonly Id[];updated:readonly Id[]}){
  if(loadingTodos||todoDocument===editor.doc)return;
  todoDocument=editor.doc;
  const has=(id:Id)=>{
    const item=editor.doc.objects[id];
    return item?.kind==="shape"&&(item.content?.kind==="todo"||item.interaction?.settings?.variant==="todo");
  };
  if(change?change.added.some(has)||change.updated.some(has):editor.doc.order.some(has))void loadTodos();
}
const stopTodoProbe=editor.listen(attachTodos);
cleanups.push(stopTodoProbe);
attachTodos();
cleanups.push(editor.listen(attachComponents));
attachComponents();
function placeProcess(point:Point){
  const box=placementBox("process",worldToScreen(point,editor.camera),editor.camera,undefined,editor.activeGrid);
  createFlowNode(editor,"process",point,{...box,rotation:0});
}
function resizablePlacement(){
  if(sectionArmed)return "section";
  if(tableTool==="tier"||tableTool==="todo"||tableTool==="calendar"||tableTool==="timer"||tableTool==="gantt"||tableTool==="task-gantt")return tableTool;
  if(cardArmed==="sticky")return placement.stickyTool;
}
function placeTier(box:{at:Point;width?:number;height?:number}){
  if(reopening||lite())return;
  const value={...newCard("tier",box.at,tr("从夯到拉")),...box};
  activateSelectionTool();
  if(editor.commitEdit({label:tr("添加分档榜单"),patches:[{op:"putObject",value}]},editor.generation,[value.id])){
    revealCanvasBox(value);
    canvas.focus({preventScroll:true});
  }
}
function tierEditable(card:TierCard){
  return !reopening&&!editor.readOnly&&editor.doc.objects[card.id]===card&&!editor.groupAt(card.id)&&
    !editor.isLocked(card.id)&&!editor.isHidden(card.id)&&editor.isInEditingScope(card.id);
}
function tierDestination(card:TierCard,p:Point,event:PointerEvent){
  if(tierEditable(card)&&document.elementFromPoint(event.clientX,event.clientY)===canvas&&targetAt(p)===card.id)
    return tierDrop(card,screenToWorld(p,editor.camera));
}
function revealTierItem(card:TierCard,target:TierSlot){
  const {x,y,w,h}=tierLayout(card).rows[target.row].slot(target.index);
  const center=localToWorld({x:x+w/2,y:y+h/2},card);
  revealCanvasBox({at:{x:center.x-w/2,y:center.y-h/2},width:w,height:h,rotation:card.rotation});
}
function openTierEditor(card:TierCard,action:TierAction,initial?:string){
  if(!tierEditable(card)||editor.busy)return;
  if(action.kind==="images"){
    if(webJoin)return;
    tierPictureTarget=card;tierImagePicker.click();return;
  }
  const generation=editor.generation;
  void import("./interaction-workbench.ts").then(({openTierList,applyLanguage})=>{
    if(lifetime.signal.aborted||generation!==editor.generation||!tierEditable(card)||editor.selection!==card.id||
      !readyForWidgets()||document.querySelector("dialog[open]"))return;
    setWorkbenchLanguage=applyLanguage;applyLanguage(language());
    openTierList({editor,canvas,signal:lifetime.signal,vault,largeImports,reveal:revealTierItem},card,action,initial);
  }).catch(()=>showCanvasNotice(tr("无法打开分档榜单")));
}
function placeTodo(box:{at:Point;width?:number;height?:number}){
  if(reopening||lite())return;
  const base=newCard("todo",box.at);
  const value={...base,...box,content:{...base.content,title:tr("待办清单")}};
  activateSelectionTool();
  if(editor.commitEdit({label:tr("添加待办清单"),patches:[{op:"putObject",value}]},editor.generation,[value.id])){
    canvas.focus({preventScroll:true});
    void loadTodos().then(surface=>surface?.focus(value.id));
  }
}
function placeTimer(box:{at:Point;width?:number;height?:number}){
  if(reopening||lite())return;
  const value={kind:"timer" as const,id:allocateId("timer"),...timerDefaults,...box};
  activateSelectionTool();
  editor.commitEdit({label:tr("添加计时器"),patches:[{op:"putObject",value}]},editor.generation,[value.id]);
  canvas.focus({preventScroll:true});
}
function placeCalendar({at,...size}:{at:Point;width?:number;height?:number}){
  const value={...createCalendar(at),...size};
  activateSelectionTool();
  editor.commitEdit({label:"插入日历",patches:[{op:"putObject",value}]},editor.generation,[value.id]);
  canvas.focus({preventScroll:true});
}
function openCalendarDay(id:Id){
  const item=editor.doc.objects[id];
  if(item?.kind!=="calendar"||editor.isLocked(id)||editor.isHidden(id))return;
  const today=localDay(),day=dayEditor.selectedDay(item)??(today.startsWith(item.month)?today:item.month+"-01");
  dayEditor.open(item,day,"write");
}
function positionTableOptions(){
  const tablePicker=required("table-picker");
  if(workspaceRoot.hasAttribute("data-layout-active")){
    const target=tablePicker.getClientRects().length?tablePicker.parentElement!:required("tool-table");
    const rect=target.getBoundingClientRect(),up=rect.top>innerHeight/2;
    const top=rect.height?rect.bottom+8:innerHeight/2;
    tableOptions.style.setProperty("--table-anchor",(rect.width?rect.left+rect.width/2:innerWidth/2)+"px");
    tableOptions.style.top=up?"auto":top+"px";
    tableOptions.style.bottom=up?innerHeight-rect.top+8+"px":"auto";
    tableOptions.style.maxHeight=Math.max(90,(up?rect.top:innerHeight-top)-16)+"px";
    return;
  }
  tableOptions.style.removeProperty("top");
  tableOptions.style.removeProperty("bottom");
  tableOptions.style.removeProperty("max-height");
  // A folded launcher disappears when the sheet closes. Anchor to the dock
  // only in that case, since the toolbox can stay visible next to More.
  const dock=mainDock.getBoundingClientRect();
  const folded=workspaceRoot.hasAttribute("data-compact-tools")&&creationTools.contains(tablePicker);
  const anchor=folded?dock:(tablePicker.getClientRects().length?tablePicker.parentElement!:required("tool-table")).getBoundingClientRect();
  tableOptions.style.setProperty("--table-anchor",anchor.left+anchor.width/2+"px");
  tableOptions.style.setProperty("--table-bottom",innerHeight-dock.top+8+"px");
}
// The launcher follows the active tool even when its button is moved by a
// workspace preset. Re-evaluate on membership and selection changes only.
function syncToolboxSelection(){
  const active=tableOptions.querySelector('button[aria-pressed="true"]');
  const count=tableOptions.querySelectorAll("button").length;
  tableOptions.style.setProperty("--tool-count",String(count||4));
  ui.patch("tool-table",{selected:!!active,"data-box-command":active?.id});
}
const toolboxSelection=new MutationObserver(syncToolboxSelection);
toolboxSelection.observe(tableOptions,{childList:true,subtree:true,attributeFilter:["aria-pressed"]});
syncToolboxSelection();
cleanups.push(()=>toolboxSelection.disconnect());
listen(tableOptions,"beforetoggle",event=>{
  const open=(event as ToggleEvent).newState==="open";
  if(open)positionTableOptions();
  ui.patch("tool-table",{"aria-expanded":open});
});
listen(window,"resize",()=>{if(tableOptions.matches(openPopover))positionTableOptions();});
listen(tableOptions,"toggle",()=>{
  if(!tableOptions.matches(openPopover))return;
  const active=tableOptions.querySelector<HTMLElement>("button:enabled[aria-pressed=true]");
  (active??tableOptions.querySelector<HTMLElement>("button:enabled")??tableOptions).focus();
});
listen(tableOptions,"click",event=>{
  if(event.target instanceof Element&&event.target.closest("button:enabled"))hidePopup(tableOptions);
});
listen(tableOptions,"keydown",event=>{
  if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(event.key))return;
  event.preventDefault();
  const choices=Array.from(tableOptions.querySelectorAll<HTMLButtonElement>("button:enabled")).filter(button=>button.getClientRects().length);
  if(!choices.length)return;
  const i=choices.findIndex(b=>b===event.target);
  const step=event.key==="ArrowLeft"||event.key==="ArrowUp"?-1:1;
  const next=event.key==="Home"?0:event.key==="End"?choices.length-1:(i+step+choices.length)%choices.length;
  choices[next].focus();
});
bindTableTools();
function bindTableTools(){
  for(const [id,tool] of [["place-table","table"],["tool-gantt","gantt"],["tool-calendar","calendar"],["tool-todo","todo"],["tool-calculator","calculator"],["tool-timer","timer"],["tool-tier","tier"]] as const)ui.on(id,"click",()=>{
    hidePopup(tableOptions);armText(true,tool);canvas.focus({preventScroll:true});
  });
}
ui.on("tool-table","click",event=>{
  // Preserve existing user-assigned shortcuts for placing a table directly.
  if(event instanceof KeyboardEvent){
    armText(tableTool!=="table","table");canvas.focus({preventScroll:true});return;
  }
  if(creationOpen())setCreationTools(false,true);
  // The main button and its arrow use popovertarget, including native light dismissal.
  // Phone shortcuts and the Zen menu dispatch the command from a different button.
  if(!(event.target instanceof Element&&event.target.closest("#tool-table")))showPopup(tableOptions,required("tool-table"));
});
ui.on("tool-section","click",()=>{armText(!sectionArmed,"section");canvas.focus({preventScroll:true});});
function armText(active:boolean,kind?:TableTool|"section"|CardKind){
  if(active&&lite()&&kind&&kind!=="sticky"){proHint();return;}
  if(active)stickers.dismiss();
  if(active){paths.cancel();setInkMode(false);}
  if(active&&textOverlay.active)textOverlay.close();
  if(active){editor.cancel();flow.cancel(true);mind.reset();}
  tableTool=active&&(kind==="table"||kind==="task-gantt"||kind==="gantt"||kind==="calendar"||kind==="tier"||kind==="todo"||kind==="timer")?kind:undefined;
  sectionArmed=active&&kind==="section";
  cardArmed=active&&(kind==="sticky"||kind==="markdown"||kind==="calculator")?kind:undefined;
  textArmed=active;textPointer=undefined;
  updateChrome();invalidate();
}
function placeCard(kind:CardKind,at:Point,fill?:string,size?:Pick<CardObject,"width"|"height">){
  if(reopening)return;
  const style=kind==="tier"||kind==="calculator"||kind==="todo"?undefined:editor.creationStyles[kind==="sticky"&&fill==="transparent"?"text":kind];
  const card=newCard(kind,size?at:gridTarget(at,editor.activeGrid),"",fill??style?.fill);
  const draft=fittedCard({...card,...style,fill:card.fill,width:size?.width??card.width,height:size?.height??card.height});
  if(kind==="sticky"&&!creation.keepEmpty){
    startCard(draft,undefined,undefined,true);
    return;
  }
  if(editor.commitEdit({label:tr("放置")+cardName(kind),patches:[{op:"putObject",value:draft}]},editor.generation,[draft.id])){
    const placed=editor.doc.objects[draft.id];
    if(isCard(placed))startCard(placed,undefined,editor.history);
  }
}
function placeSection(geometry:Parameters<typeof createSection>[0]){
  activateSelectionTool();
  const section={...createSection(geometry),...editor.creationStyles.section};
  if(editor.commitEdit({label:tr("创建区域框"),patches:[{op:"putObject",value:section}]},editor.generation,[section.id]))
    editSection(editor.doc.objects[section.id] as SectionObject);
}
function editSection(section:SectionObject){
  if(reopening||editor.busy||editor.isLocked(section.id)||editor.isHidden(section.id))return;
  editor.select(section.id);placeOverlay();
  if(formatBar.openObjectSection("section")&&section.title===DEFAULT_SECTION_TITLE)
    propertyHost.querySelector<HTMLInputElement>('input[name="section-title"]')?.select();
}
function wrapSelectionInSection(){
  if(desktop&&localSelection())return;
  const patch=displayPatch();
  let bounds:Rect|undefined;
  for(const id of editor.selectedIds){
    const item=editor.doc.objects[id];
    if(item.kind==="section")continue;
    const range=editor.selectedTopics.get(id);
    if(item.kind==="mindmap"&&range){
      const rows=motion.topics.liveRows(id),map=mind.displayMap(item);
      for(const topicId of range){
        const topic=topicBox(map,topicId,rows);
        if(topic)bounds=mergeBounds(bounds,boxBounds(topic.box));
      }
    }else{
      const group=projector.group(id,patch);
      if(group)bounds=mergeBounds(bounds,group.bounds);
    }
  }
  const geometry=bounds&&sectionAround(bounds);
  if(geometry)placeSection(geometry);
  else clipboardStatus(tr("选区超出区域框可用尺寸。"));
}
function selectSectionContents(section:SectionObject){
  const area=sectionContent(section);
  const ids=new Set(projector.query(area,displayPatch()).filter(group=>!group.section&&sectionContains(area,group.bounds)).map(group=>group.id));
  const groups=new Map<Id,boolean>();
  const selected=[...ids].filter(id=>{
    const group=selectionGroupOf(editor.doc,id);
    if(!group)return true;
    if(!groups.has(group))groups.set(group,groupUnit(editor.doc,group).every(id=>editor.isHidden(id)||ids.has(id)));
    return groups.get(group);
  });
  if(selected.length)editor.selectObjects(selected);
  else clipboardStatus(tr("区域内没有完整包含的可见对象。"));
}
function startWireframeField(bar:WireframeHeader,item:TextObject){
  if(reopening||editor.busy||textOverlay.active||editor.anyLocked(bar.ids)||
    bar.ids.some(id=>editor.isHidden(id)||!editor.isInEditingScope(id)))return;
  inspectorDraft?.reset();activateSelectionTool();dismissCanvasPanel();
  editor.select(bar.text?.id??bar.outline.id);
  const generation=editor.generation;
  const caption=bar.variant==="browser"?tr("地址栏"):tr("窗口标题");
  textOverlay.show(item,(text,_follow,outside)=>{
    if(text!==undefined)saveWireframeField(editor,bar,item,text,generation);
    updateSelectionControls();updateChrome();invalidate();
    if(!outside)canvas.focus({preventScroll:true});
  },{kind:"label",multiline:false,singleLineLabel:caption,fill:"transparent",weight:item.fontWeight??500,
    nodeStyle:{textColor:standaloneInk(item,activeTheme)}},true,bar.text?{kind:"text",id:item.id}:undefined);
  updateSelectionControls();updateChrome();placeOverlay();invalidate();
}
function startText(item:TextObject,initial=false,placed?:History){
  if(reopening||editor.busy||textOverlay.active||editor.isLocked(item.id)||editor.isHidden(item.id))return;
  const header=wireframeText(editor.doc,item.id);
  if(header)return startWireframeField(header,item);
  inspectorDraft?.reset();exitMind();setFlowMode();armText(false);editor.setTool("select");dismissCanvasPanel();
  const generation=editor.generation, existing=objectById(editor.doc,item.id);
  if(existing)editor.select(item.id);
  textFormatDraft=item;
  textOverlay.show({...item,...textFrame(item)},(text,_follow,outside)=>{
    const styled=textFormatDraft??item;textFormatDraft=undefined;
    const saved=text!==undefined&&objectById(editor.doc,item.id)===existing&&saveText(editor,generation,styled,text,styled!==item,!existing||initial,placed);
    if(!saved)updateSelectionControls();
    updateChrome();invalidate();
    if(!outside)canvas.focus({preventScroll:true});
  },undefined,false,{kind:"text",id:item.id,...(!existing||initial?{at:item.at}:{})});
  updateSelectionControls();updateChrome();placeOverlay();invalidate();
}

function revealCanvasBox(item:Box){
  const bounds=boxBounds(item),a=worldToScreen(bounds.min,editor.camera),b=worldToScreen(bounds.max,editor.camera);
  const usable=unobstructedWidth(),margin=24,right=usable-margin,bottom=height-86;
  const left=unobstructedLeft()+margin;
  const x=b.x-a.x>right-left?(left+right-a.x-b.x)/2:a.x<left?left-a.x:b.x>right?right-b.x:0;
  const y=b.y-a.y>bottom-margin?(height-a.y-b.y)/2:a.y<margin?margin-a.y:b.y>bottom?bottom-b.y:0;
  if(x||y)editor.pan({x,y});
}
function startCard(item:CardObject,screen?:Point,placed?:History,deferPlacement=false){
  if(reopening||editor.busy||textOverlay.active||editor.isLocked(item.id)||editor.isHidden(item.id))return;
  inspectorDraft?.reset();activateSelectionTool();dismissCanvasPanel();
  if(isTierCard(item)){openTierEditor(item,{kind:"settings"});return;}
  if(item.content.kind==="todo"){
    void loadTodos().then(surface=>{if(editor.doc.objects[item.id]===item)surface?.edit(item.id);});
    return;
  }
  const generation=editor.generation;
  let existing=objectById(editor.doc,item.id);
  editor.select(existing?item.id:undefined);
  const offset=screen?cardOffsetAt(item,worldToLocal(screenToWorld(screen,editor.camera),item))??0:0;
  if(deferPlacement)sounds.cue("place");
  textOverlay.showCard(item,(next,outside)=>{
    if(next&&editor.generation===generation&&objectById(editor.doc,item.id)===existing){
      editor.commitEdit({label:(existing?tr("编辑"):tr("插入"))+cardName(item.content.kind),patches:cardPatches(editor,next,vault)},generation,[item.id],placed);
    }
    updateSelectionControls();updateChrome();invalidate();
    if(!outside)canvas.focus({preventScroll:true});
  },offset,!existing&&!deferPlacement,deferPlacement?()=>{
    // Keep an untouched field out of history, autosave and collaboration. Once typing
    // begins, recovery needs the original frame, including its drag-defined size.
    if(!objectById(editor.doc,item.id)&&editor.commitEdit({label:tr("放置便签"),patches:[{op:"putObject",value:item}]},generation,[item.id])){
      existing=editor.doc.objects[item.id];placed=editor.history;
    }
  }:undefined);
  updateChrome();placeOverlay();invalidate();
}
// The saved camera belongs to the board, not to the transient text field.
let nodeFocus:{before:Camera;zoom:number;width:number;height:number;generation:symbol}|undefined;
function boardCamera(){
  const original=boardFind?.savedCamera;
  if(original)return original;
  const focus=nodeFocus;
  if(!focus||editor.generation!==focus.generation||editor.camera.zoom!==focus.zoom)return editor.camera;
  // The Android keyboard and the tablet header can resize the viewport independently.
  return panBy(focus.before,{x:(width-focus.width)/2,y:(height-focus.height)/2});
}
function focusNode(box:Box,fontSize:number){
  zoomMotion.cancel();
  const visible=overlayViewport(viewport.getBoundingClientRect());
  const area=android||zen?visible:{...visible,top:visible.top+60,bottom:visible.bottom-90};
  const before=editor.camera,next=nodeEditCamera(before,box,fontSize,area);
  if(next===before)return false;
  nodeFocus={before,zoom:next.zoom,width,height,generation:editor.generation};
  editor.setCamera(next);
  return true;
}
function endNodeFocus(){
  if(!nodeFocus)return;
  const camera=boardCamera();
  nodeFocus=undefined;
  editor.setCamera(camera);
}
function startFlowLabel(item:ShapeObject,screen?:Point,draft?:TextDraft){
  if(isCard(item)){startCard(item,screen);return;}
  if(reopening||editor.busy||textOverlay.active||editor.isLocked(item.id)||editor.isHidden(item.id))return;
  if(isGantt(item)){editor.select(item.id);expandChart(item);return;}
  if(isComponent(item)){editor.select(item.id);if(!lite())componentInspector?.open(true);return;}
  inspectorDraft?.reset();dismissCanvasPanel();editor.select(item.id);
  const generation=editor.generation;
  const darkFill=darkFlowPaint(item).fill,fill=activeTheme==="dark"?darkFill:item.fill;
  const media=item.assetId&&editor.doc.assets[item.assetId];
  const label:TextObject={...flowLabelBox(item,media&&isImageAsset(media)?media:undefined),kind:"text",id:item.id,text:item.label,fontFamily:item.fontFamily,
    fontSize:item.labelFontSize??flowLabelDefaults.shape.size,color:item.nodeStyle?.textColor??diagramInk(labelSurface(fill,activeTheme),activeTheme),align:item.nodeStyle?.align??"center"};
  if(!focusNode(item,label.fontSize))revealCanvasBox(item);
  textOverlay.show(label,(text,_follow,outside)=>{
    endNodeFocus();
    if(text!==undefined&&editor.generation===generation&&objectById(editor.doc,item.id)===item){
      if(desktopFiles&&item.id===desktopNamingId&&text.trim()===item.label&&item.label&&!desktopNodeName()){
        desktopConfirmedNode=item.id;
        desktopEdited();
      }
      setFlowNodeLabel(editor,item.id,text);
    }
    updateChrome();invalidate();if(!outside)canvas.focus({preventScroll:true});
  },{kind:"label",fill:item.fill,darkFill,weight:item.labelFontWeight??flowLabelDefaults.shape.weight,
    multiline:item.shape!=="diamond",vertical:item.labelDirection==="vertical",nodeStyle:item.nodeStyle,backdrop:()=>view.labelBackdrop(item.id)},true,{kind:"label",id:item.id},undefined,draft);
  updateChrome();placeOverlay();invalidate();
}

function changeHistory(redo:boolean){
  if(textOverlay.active||ink.drawing)return;
  if(summaries.picking){summaries.history(redo);return;}
  const editing=paths.mode==="anchors",id=editing?paths.pointer?.id:undefined;
  flow.cancel();mind.cancelPointer();paths.history(redo);
  releasePathPointer(id);if(editing)canvas.focus({preventScroll:true});refreshPath();
}
ui.on("undo","click",()=>outlineEditor.active?outlineEditor.history(false):changeHistory(false));
ui.on("redo","click",()=>outlineEditor.active?outlineEditor.history(true):changeHistory(true));
bindCanvasSwitch(ui,lifetime.signal,"delete-connected-lines",enabled=>{
  editor.deleteConnectedLines=enabled;
});
bindCanvasSwitch(ui,lifetime.signal,"settings-grid-snap",enabled=>{
  snapGrid=enabled;
  syncSnapping();
});
let avoidanceToken=0;
const toggleAvoidance=bindCanvasSwitch(ui,lifetime.signal,"object-avoidance",enabled=>{
  const token=++avoidanceToken;
  if(!enabled){
    if(avoidance){
      if(editor.finishingDrop)editor.cancel();
      projector.forgetPreparedMoves();
      avoidance.reset();avoidance=undefined;editor.prepareAvoidance=undefined;editor.prepareDrop=undefined;textOverlay.onSubmitting=undefined;
      scenePatchDirty=true;invalidate();
    }
    return;
  }
  void import("../session/object-avoidance.ts").then(({ObjectAvoidance})=>{
    if(token!==avoidanceToken||lifetime.signal.aborted)return;
    const controller=avoidance=new ObjectAvoidance(editor,projector,message=>clipboardStatus(message,true),avoidanceHost());
    editor.prepareAvoidance=avoidance.plan;
    editor.prepareDrop=avoidance.prepareDrop;
    // Text fields close before their transaction runs. Restore their original
    // editing mode and selection if a fixed obstacle prevented publication.
    textOverlay.onSubmitting=draft=>{
      if(!draft)return;
      controller.rejected=false;
      const doc=editor.doc;
      queueMicrotask(()=>{
        if(controller.rejected&&avoidance===controller&&doc===editor.doc&&!textOverlay.active&&!lifetime.signal.aborted)
          restoreTextDraft(draft);
      });
    };
  }).catch(()=>{
    if(token!==avoidanceToken||lifetime.signal.aborted)return;
    toggleAvoidance();
    clipboardStatus(tr("自动避让加载失败，已关闭。请刷新后重试。"),true);
  });
});
cleanups.push(()=>{avoidance?.reset();editor.prepareAvoidance=undefined;editor.prepareDrop=undefined;textOverlay.onSubmitting=undefined;});
const toggleSnap=bindCanvasSwitch(ui,lifetime.signal,"settings-drag-snap",enabled=>{
  snapMoves=enabled;
  ui.patch("drag-snap",{"aria-pressed":enabled});
  syncSnapping();
});
ui.on("drag-snap","click",event=>{
  toggleSnap(event);
  if(!nativeWorkspace)canvas.focus({preventScroll:true});
});
const toggleFullscreen=android||obsidian?undefined:bindFullscreen(ui,lifetime.signal,nativeWorkspace,message=>clipboardStatus(message,true));
function leaveZenView(){
  if(ui.control("fullscreen").read()["aria-pressed"])void toggleFullscreen?.();
  else if(zen)toggleZen();
}
function toggleZen(){
  if(android||obsidian||closingDesktop||reopening||hasContact()||textOverlay.inComposition||composingLayerSearch||
    document.querySelector("dialog[open]")||root.inert)return;
  if(outlineEditor.active){
    outlineEditor.close();
    if(outlineEditor.active)return;
  }
  dismissArrange();
  formatBar.close();
  if(creationOpen())setCreationTools(false);
  for(const menu of root.querySelectorAll<HTMLDetailsElement>(".header-disclosure[open]"))menu.open=false;
  for(const popup of root.querySelectorAll<HTMLElement>(openPopover))hidePopup(popup);
  zen=!zen;
  zenProperties=false;
  workspaceRoot.toggleAttribute("data-zen",zen);
  layoutController?.schedule();
  present(()=>ui.patch("zen-mode",{selected:zen}));
  syncMindPanel();
  updateChrome();
  size();
  invalidate();
  if(!textOverlay.active)canvas.focus({preventScroll:true});
}
bindWindowControls();
function bindWindowControls(){
  ui.on("zen-mode","click",toggleZen);
  ui.on("zen-focus","click",()=>canvas.focus({preventScroll:true}));
  ui.on("zen-action","click",event=>{
    const command=event.target instanceof Element?event.target.closest<HTMLElement>("[data-zen-command]")?.dataset.zenCommand:undefined;
    if(!command||!zen||lockControlsBusy()||closingDesktop||ui.control(command).read().disabled)return;
    if(command==="zen-mode"){toggleZen();return;}
    if(command.startsWith("tool-")&&paths.mode){paths.cancel();refreshPath();}
    ui.dispatch(command,"click",event);
    if(!boardFind?.active&&!textOverlay.active&&!document.querySelector("dialog[open]"))canvas.focus({preventScroll:true});
  });
  if(toggleFullscreen)ui.on("fullscreen","click",()=>{
    if(lockControlsBusy()||closingDesktop||embedding?.changing)return;
    if(embedding?.embedded){
      void embedding.popOut().then(opened=>{if(opened)void toggleFullscreen();});
      return;
    }
    void toggleFullscreen();
    if(desktopFileCenter?.open||document.activeElement===canvas)return;
    if(outlineEditor.active)outlineEditor.focus();else canvas.focus({preventScroll:true});
  });
  if(windows){
    function syncMaximized(){
      void desktopMaximized().then(maximized=>{
        if(!lifetime.signal.aborted)ui.patch("desktop-maximize",{"data-maximized":maximized?"true":undefined});
      },()=>{});
    }
    function runWindowAction(action:()=>Promise<void>){
      void action().catch(error=>{
        if(!lifetime.signal.aborted){savedHint=tr("窗口操作失败 · ")+String(error);updateStatus();}
      });
    }
    const topId="desktop-always-on-top";
    let changingTop=false;
    async function syncWindowTop(toggle:boolean){
      if(changingTop)return;
      changingTop=true;
      try{
        if(toggle)await setDesktopAlwaysOnTop(!ui.control(topId).read()["aria-pressed"]);
        const active=await desktopAlwaysOnTop();
        if(!lifetime.signal.aborted)ui.patch(topId,{"aria-pressed":active});
      }finally{changingTop=false;}
    }
    runWindowAction(()=>syncWindowTop(false));
    ui.on(topId,"click",()=>runWindowAction(async()=>{
      if(embedding?.changing||embedding?.embedded&&!await embedding.popOut())return;
      await syncWindowTop(true);
    }));
    if(__DESKTOP_LAYOUT__){
      const blocked=()=>lockControlsBusy()||closingDesktop||securityBusy||textOverlay.inComposition||
        composingLayerSearch||root.inert||!!root.querySelector("dialog[open]");
      embedding=desktopEmbed({
        root,signal:lifetime.signal,blocked,
        prepare:async()=>{
          if(blocked())return false;
          textOverlay.finishOutside(null);
          if(textOverlay.active)return false;
          ui.compactSettings.set(undefined);
          for(const popup of root.querySelectorAll<HTMLElement>(openPopover))hidePopup(popup);
          if(ui.control("fullscreen").read()["aria-pressed"])await toggleFullscreen?.();
          return !blocked()&&!ui.control("fullscreen").read()["aria-pressed"];
        },
        changed:editing=>{
          ui.patch("desktop-embed",{"aria-pressed":editing});
          layoutController?.schedule();
          size();invalidate();syncMaximized();
          if(!textOverlay.active&&!root.querySelector("dialog[open]"))canvas.focus({preventScroll:true});
        },
        error:message=>clipboardStatus(message,true),
      });
      ui.on("desktop-embed","click",embedding.toggle);
    }
    listen(window,"resize",syncMaximized);
    syncMaximized();
    ui.on("desktop-minimize","click",()=>runWindowAction(minimizeDesktopWindow));
    ui.on("desktop-maximize","click",()=>runWindowAction(async()=>{
      if(ui.control("fullscreen").read()["aria-pressed"])return;
      await toggleDesktopMaximized();
      syncMaximized();
    }));
    ui.on("desktop-close","click",()=>void requestDesktopClose());
  }
}
function lockControlsBusy():boolean{
  return reopening||!!summaries.pointer||editor.busy||ink.drawing||outlineEditor.dragging||Boolean(rightPress||flow.pointer||mind.pointer||paths.pointer||textPointer);
}
function restoreCaption(id:Id):string{
  return editor.hasHiddenEndpoint(id)?tr("显示连线和端点"):tr("显示此层");
}
function changeVisibility(ids:readonly Id[]|undefined,visible:boolean){
  if(lockControlsBusy())return false;
  inspectorDraft?.reset();flow.cancel();paths.cancel();mind.cancelPointer();nodeTap=undefined;
  const changed=ids?editor.setLayerVisibility(ids,visible):editor.showAllLayers();
  if(changed){
    sounds.cue(visible?"unfold":"fold");
    savedHint=visible?tr("已显示图层"):tr("已隐藏图层，可在图层面板按名称找回");
    refreshPath();
  }
  return changed;
}
ui.on("layer-hide","click",()=>{
  const id=editor.selection;
  if(id&&changeVisibility(editor.selectedIds,false))(layerElement(id)??searchInput).focus({preventScroll:true});
});
ui.on("layer-show-all","click",()=>{
  if(changeVisibility(undefined,true))searchInput.focus({preventScroll:true});
});
function changeObjectLocks(on:boolean,all=false,temporary=false){
  if(desktop&&!all&&localSelection())return;
  if(lockControlsBusy()||textOverlay.active||!all&&!editor.selectedIds.length)return;
  inspectorDraft?.reset();flow.cancel();paths.cancel();mind.cancelPointer();nodeTap=undefined;
  const changed=all?editor.unlockAll():temporary?editor.setLayerLocks(editor.selectedIds,on):editor.setBoardLocks(editor.selectedIds,on);
  if(changed){
    sounds.cue(on?"lock":"unlock");
    savedHint=all?tr("已解锁全部对象"):!on?tr("所选对象已解锁"):temporary?tr("所选图层已临时锁定，仅限本次打开"):tr("所选对象已锁定，随工程保存");
    canvas.focus({preventScroll:true});
  }
  refreshPath();
}
ui.on("layer-lock","click",()=>{changeObjectLocks(true,false,true);unlockButton?.focus({preventScroll:true});});
ui.on("layer-unlock","click",()=>{changeObjectLocks(false);lockButton?.focus({preventScroll:true});});
ui.on("layer-search-clear","keydown",layerSearchKey);
ui.on("layer-search-clear","click",()=>{
  clearLayerInput();searchInput.focus({preventScroll:true});applyLayerSearch("");
});
ui.on("layer-newer","click",()=>{
  if(layerPanel&&layerPage>0){layerPage--;updateLayers();layerPanel.scrollTop=0;}
});
ui.on("layer-older","click",()=>{
  if(layerPanel&&(layerPage+1)*LAYER_PAGE_SIZE<listedLayers.length){layerPage++;updateLayers();layerPanel.scrollTop=0;}
});
ui.on("layer-locate","click",()=>{
  const id=editor.selection;if(!id)return;
  if(withinLayerPage(id))updateLayers();
  else if(layerTerm){clearLayerInput();applyLayerSearch("",id);}
  showLayer(id,true);
});
function locateRescuedObject(id:Id){
  if(!objectById(editor.doc,id)||editor.busy||textOverlay.active||reopening||ink.drawing||closingDesktop)return false;
  if(editor.isHidden(id)&&!changeVisibility([id],true))return false;
  activateSelectionTool();
  updateScene();
  const group=projector.group(id,scenePatch);
  if(!group)return false;
  rescueMarkers?.focus(id);
  zoomMotion.cancel();editor.select(id);
  editor.setCamera(fitCanvas([group],canvasViewport(true)));
  canvas.focus({preventScroll:true});invalidate();
  return true;
}
function revealLayerObject(id:Id){
  const bounds=projector.selectedBounds([id],displayPatch());if(!bounds)return;
  const a=worldToScreen(bounds.min,editor.camera),b=worldToScreen(bounds.max,editor.camera);
  const right=unobstructedWidth(),bottom=Math.max(1,height-76);
  const left=unobstructedLeft();
  if(b.x<left||a.x>right||b.y<0||a.y>bottom){
    editor.pan({x:(left+right-a.x-b.x)/2,y:(bottom-a.y-b.y)/2});
  }
}
ui.on("layers","click",event=>{
  const row=keyboardLayer(event.target);
  if(row?.dataset.id&&!textOverlay.active){
    if(editor.isHidden(row.dataset.id)){changeVisibility([row.dataset.id],true);return;}
    if(paths.mode){paths.cancel();refreshPath();}
    if(mind.active)exitMind();
    editor.select(row.dataset.id,(event as MouseEvent).shiftKey);
    if(panel==="layers"&&editor.selectedIds.length===1)revealLayerObject(row.dataset.id);
    if(tables.table)tables.select();
  }
});

function setPanel(open:WorkspacePanel|undefined) {
  panel=open;
  present(()=>{ui.patch("layers-panel",{hidden:!open});ui.patch("toggle-layers",{"aria-expanded":Boolean(open)});});
  invalidate();
}
function dismissCanvasPanel(){
  if(!zen&&panel)setPanel(undefined);
}
bindLayerPanel();
function bindLayerPanel(){
  if(layerPanel){
    const toggle=required("toggle-layers"),sheet=layerPanel;
    const close=()=>{
      setPanel(undefined);
      (phoneView?.matches?required("phone-menu-open"):toggle).focus({preventScroll:true});
    };
    ui.on("toggle-layers","click",event=>{
      const open=!panel;
      if(open)formatBar.close();
      setPanel(open?"layers":undefined);
      if(open){
        if(compactProperties.matches)sheet.scrollTop=0;
        if(event.detail===0)searchInput.focus({preventScroll:true});
      }
    });
    ui.on("close-layers","click",close);
    ui.on("layers-panel","keydown",event=>{
      if(event.key==="Escape"&&!event.defaultPrevented&&!event.isComposing&&event.keyCode!==229&&!composingLayerSearch){
        event.preventDefault();close();
      }
    });
  }
}
listen(compactPanels,"change",invalidate);
function desktopMenuBlock(){
  if(outlineEditor.active)return tr("请先从大纲切回脑图");
  if(textOverlay.active||textOverlay.inComposition)return tr("请先完成文字编辑");
  if(paths.mode||flow.working||lockControlsBusy()||closingDesktop||root.querySelector("dialog[open]"))return tr("请先完成当前操作");
}
function currentDesktopSections(kind:DesktopMenuKind,only?:ReadonlySet<string>){
  return desktopMenuSections(kind,editor,{
    topic:singleTopicSelection(),
    cells:!!tables.range,waypoint:!!flow.selectedWaypoint,placing:selectionToolsPaused||!!desktopProperties?.detail||!!ganttSelection.current,
    groups:kind==="arrange"&&(!only||["group","ungroup","enter","leave"].some(id=>only.has(id)))?availableGroupActions():[],
  },only);
}
// Updating the camera alone must not trigger menu eligibility checks.
function syncLayoutCommands(){
  const state=[editor.doc,editor.selectedIds,editor.selectedTopics,editor.busy,editor.lockedSelectionCount,
    tables.range,desktopProperties?.detail,ganttSelection.current,flow.selectedWaypoint,selectionToolsPaused,mind.selected,desktopMenuBlock(),language()];
  if(state.every((value,i)=>layoutContext[i]===value))return;
  layoutContext=state;
  layoutController?.update();
}
// Layer eligibility scans the order. Only derive it while the menu is visible.
function refreshDesktopMenu(){
  const disclosure=desktopMenus.find(menu=>menu.open);
  if(!disclosure){ui.desktopMenu.set(undefined);return;}
  const kind=disclosure.dataset.desktopMenu as DesktopMenuKind;
  ui.desktopMenu.set({kind,sections:currentDesktopSections(kind),blocked:desktopMenuBlock(),run(command){
    if(!disclosure.open||desktopMenuBlock())return;
    if(!currentDesktopSections(kind).some(section=>section.items.some(item=>item.command===command&&!item.disabled)))return;
    disclosure.open=false;
    canvas.focus({preventScroll:true});
    runDesktopCanvasCommand(command);
  }});
}
function runDesktopCanvasCommand(command:DesktopMenuCommand){
  if(command==="board-find"){boardFind?.open();return;}
  if(desktopCommandBlocked(command))return;
  if(isArrangeCommand(command)){arrangeSelection(editor,command);return;}
  switch(command){
    case "separate":separateObjects();return;
    case "topic-align-left":case "topic-align-center":case "topic-align-right":
      alignDesktopTopics(editor,singleTopicSelection(),command);return;
    case "cut":case "copy":case "paste":void desktopClipboard(command);return;
    case "select-all":if(tables.range)tables.select();else selectBoardObjects();return;
    case "copy-board-markdown":copyBoardMarkdown();return;
    case "duplicate":duplicateSelection();return;
    case "delete":{
      const topic=singleTopicSelection();
      if(tables.range)tables.clearCells();
      else if(flow.selectedWaypoint)flow.removeSelectedWaypoint();
      else if(topic)deleteFocusedTopic(topic);
      else deleteBoardSelection(editor);
      return;
    }
    case "group":case "ungroup":case "enter":case "leave":invokeGroup(command);return;
    case "lock":changeObjectLocks(editor.lockedSelectionCount!==editor.selectedIds.length);return;
    case "unlock":changeObjectLocks(false);return;
    case "unlock-all":changeObjectLocks(false,true);return;
    case "wrap-section":wrapSelectionInSection();return;
  }
}
function desktopCommandBlocked(command:DesktopMenuCommand){
  if((ganttSelection.current||desktopProperties?.detail)&&command!=="select-all"&&command!=="copy-board-markdown")return true;
  if(localSelection()&&(isArrangeCommand(command)||command==="separate"))return true;
  if(flow.selectedWaypoint&&(command==="copy"||command==="cut"||command==="paste"))return true;
  return false;
}
bindDesktopMenus();
function bindDesktopMenus(){
  for(const menu of desktopMenus){
    listen(menu,"toggle",()=>{
      if(menu.open){
        desktopFileCenter?.close();
        menu.querySelector(".header-popover")!.scrollTop=0;
      }
      refreshDesktopMenu();
    });
    listen(menu,"keydown",event=>{
      if(event.defaultPrevented||event.isComposing||event.keyCode===229||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
      const {key}=event;
      if(menu.open&&(key==="ArrowLeft"||key==="ArrowRight")){
        event.preventDefault();
        const visible=Array.from(workspaceRoot.querySelectorAll<HTMLDetailsElement>("[data-desktop-menu]"))
          .filter(el=>el.getClientRects().length);
        if(!visible.length)return;
        const next=visible[(visible.indexOf(menu)+(key==="ArrowRight"?1:-1)+visible.length)%visible.length];
        next.querySelector("summary")!.focus({preventScroll:true});next.open=true;
        return;
      }
      if(key!=="ArrowDown"&&key!=="ArrowUp"&&!(menu.open&&(key==="Home"||key==="End")))return;
      event.preventDefault();
      if(!menu.open||ui.desktopMenu.read()?.kind!==menu.dataset.desktopMenu){
        menu.open=true;desktopFileCenter?.close();present(refreshDesktopMenu);
      }
      const items=enabledMenuItems(menu),at=items.indexOf(event.target as HTMLButtonElement);
      if(!items.length)return;
      const target=key==="Home"?0:key==="End"?items.length-1:key==="ArrowDown"?at+1:at<0?-1:at-1;
      items.at(target%items.length)?.focus();
    });
  }
  for(const popover of headerPopovers){
    const disclosure=popover.parentElement as HTMLDetailsElement;
    const summary=disclosure.querySelector("summary")!;
    const close=()=>{summary.focus({preventScroll:true});disclosure.open=false;};
    listen(disclosure,"keydown",event=>{
      if(event.key!=="Escape"||event.defaultPrevented||event.isComposing||!disclosure.open)return;
      event.preventDefault();close();
    });
    listen(disclosure,"focusout",event=>{
      if(event.relatedTarget instanceof Node&&!disclosure.contains(event.relatedTarget))disclosure.open=false;
    });
    listen(document,"pointerdown",event=>{
      if(disclosure.open&&event.target instanceof Node&&!disclosure.contains(event.target))disclosure.open=false;
    });
    listen(disclosure,"toggle",()=>{
      if(disclosure.open&&compactProperties.matches)formatBar.close();
      invalidate();
    });
  }
}
function setCreationTools(open:boolean,restoreFocus=false){
  if(restoreFocus)creationToggle.focus({preventScroll:true});
  present(()=>{
    ui.patch("toggle-creation",{"aria-expanded":open});
    ui.patch("creation-tools",{"data-open":open?"true":undefined});
  });
  invalidate();
}
function creationOpen(){return creationToggle.getAttribute("aria-expanded")==="true";}
ui.on("toggle-creation","click",event=>{
  if(creationToggle.getAttribute("aria-haspopup")==="dialog"){ui.customizeInterface();return;}
  const open=!creationOpen();
  if(open)formatBar.close();
  setCreationTools(open);
  if(open&&event.detail===0){
    const first=[...creationTools.querySelectorAll<HTMLButtonElement>("button:enabled")].find(button=>button.getClientRects().length);
    first?.focus();
  }
});
ui.on("creation-tools","click",event=>{
  if(creationOpen()&&event.target instanceof Element&&event.target.closest("button")){
    setCreationTools(false,creationTools.contains(document.activeElement));
  }
});
// Pointer users can immediately use the displayed shortcuts. Keyboard users keep their place in the dock.
listen(workspaceRoot,"click",event=>{
  if(!(event.target instanceof Element)||!event.target.closest("#main-tools,[data-layout-zone] .tool"))return;
  const selector=desktop?"button[aria-pressed]":"#tool-mind,#tool-connect";
  // Moving focus before React handles the table button would close the compact picker.
  if(event.detail>0&&event.target.closest(selector)&&!creationOpen())canvas.focus({preventScroll:true});
});
listen(mainDock,"keydown",event=>{
  if(event.key==="Escape"&&creationOpen()){
    event.preventDefault();setCreationTools(false,true);
  }
});
listen(mainDock,"focusout",event=>{
  if(creationOpen()&&event.relatedTarget instanceof Node&&event.relatedTarget!==creationToggle&&!creationTools.contains(event.relatedTarget)){
    setCreationTools(false);
  }
});
listen(document,"pointerdown",event=>{
  if(creationOpen()&&event.target instanceof Node&&!creationTools.contains(event.target)&&!creationToggle.contains(event.target)){
    setCreationTools(false,creationTools.contains(document.activeElement));
  }
});
mainDock.addEventListener("dock-layout-change",()=>{
  if(creationOpen())setCreationTools(false);
  if(tableOptions.matches(openPopover))positionTableOptions();
},{signal:lifetime.signal});

bindToolStrips();
function bindToolStrips(){
  for(const strip of root.querySelectorAll<HTMLElement>(".tool-strip,[data-canvas-bottom]")){
    listen(strip,"focusin",event=>{
      const target=event.target;
      if(!(target instanceof HTMLElement)||!target.matches(":focus-visible")||strip.scrollWidth<=strip.clientWidth)return;
      const control=target.closest<HTMLElement>("button,label")??target;
      // Native Tab scrolling can stop as soon as a sliver of a button is visible.
      // Adjust this rail alone, after the browser has placed keyboard focus.
      requestAnimationFrame(()=>{
        if(lifetime.signal.aborted||document.activeElement!==target)return;
        const edge=strip.getBoundingClientRect().left+strip.clientLeft,box=control.getBoundingClientRect();
        const start=box.left-edge-4,end=box.right-edge-strip.clientWidth+4;
        if(start<0)strip.scrollLeft+=start;
        else if(end>0)strip.scrollLeft+=end;
      });
    });
    listen(strip,"wheel",event=>{
      if(event.defaultPrevented||event.ctrlKey||event.metaKey||!event.deltaY||Math.abs(event.deltaX)>=Math.abs(event.deltaY)||strip.scrollWidth<=strip.clientWidth)return;
      if(creationOpen()&&event.target instanceof Node&&creationTools.contains(event.target))return;
      const pixels=normalizeWheel({x:0,y:event.deltaY},event.deltaMode as 0|1|2,16,{x:strip.clientWidth,y:strip.clientWidth});
      strip.scrollLeft+=pixels.y;event.preventDefault();
    },{passive:false});
  }
}

function creationMap(map:MindMap){
  const blank={...map,layout:creationLayout};
  return useMindExample?mindExample(blank,language()==="en",localDay()):blank;
}
function refreshMindCreation(){
  const sample=newMindDraft(editor,{x:0,y:0},"preview-map","preview-root");
  placement.setMindMap(creationMap({...sample.map,...editor.creationStyles.mindmap}));
  ui.patch("mind-use-example",{checked:useMindExample});
  ui.patch("mind-create-layout",{value:creationLayout});
}
function placeMindMap(draft:TopicDraft){
  const map=creationMap(draft.map);
  if(!useMindExample){startTopic({...draft,map});return;}
  if(!editor.commitEdit({label:tr("新建脑图"),patches:[{op:"putObject",value:map}]},draft.generation,[map.id]))return;
  const generation=editor.generation;
  enterMind({mapId:map.id,topicId:map.rootId});
  // The creation strip and the selected topic's tools occupy different rows.
  // Use the latter once mounted, after the selection's own reveal callback.
  requestAnimationFrame(()=>{
    if(lifetime.signal.aborted||editor.busy||mind.pointer||textOverlay.active||outlineEditor.active||
      mind.selected?.mapId!==map.id||mind.selected.topicId!==map.rootId||editor.generation!==generation)return;
    updateScene();
    const group=projector.group(map.id,scenePatch);
    if(group)editor.setCamera(fitCanvas([group],canvasViewport(),undefined,editor.camera));
  });
}
bindMindCreation();
function bindMindCreation(){
  for(const layout of MIND_LAYOUTS)ui.on("mind-create-"+layout,"click",()=>{
    if(!mind.armed)return;
    creationLayout=layout;hidePopup(creationMenu);refreshMindCreation();
    canvas.focus({preventScroll:true});invalidate();
  });
  ui.on("mind-use-example","change",event=>{
    if(!mind.armed)return;
    useMindExample=(event.target as HTMLInputElement).checked;
    refreshMindCreation();updateChrome();invalidate();
  });
  for(const id of ["mind-create-layout","mind-use-example"])ui.on(id,"keydown",event=>{
    if(event.key==="Escape"&&mind.armed&&!creationMenu.matches(openPopover)){
      event.preventDefault();event.stopPropagation();armMind(false);canvas.focus({preventScroll:true});
    }
  });
  ui.on("tool-mind","click",()=>armMind(!mind.armed));
  ui.on("mind-child","click",()=>requestTopic("child"));
  ui.on("mind-sibling","click",()=>requestTopic("sibling"));
  for(const relation of quickAddRelations){
    const button=quickAddButtons[relation];
    ui.on(button.id,"click",()=>{
      const ref=quickTopicSelection();
      if(button.hidden||!ref||ref.mapId!==quickAddTarget?.mapId||ref.topicId!==quickAddTarget.topicId)return;
      const side=relation==="child-left"?"left":relation==="child"&&quickAddTarget.directed?"right":undefined;
      requestTopic(relation==="child-left"?"child":relation,false,false,ref,side);
    });
  }
  ui.on("mind-add-time","click",()=>{
    const ref=mind.selected,map=ref&&getMap(editor,ref.mapId);
    if(!ref||!map)return;
    const scope=topicStructureView(map,ref.topicId);
    if(scope.layout==="timeline")openTimelineEditor({kind:"add",mapId:map.id,topicId:scope.rootId});
  });
  ui.on("mind-schedule","click",()=>{
    const ref=mind.selected,map=ref&&getMap(editor,ref.mapId);
    if(!ref||!map)return;
    const scope=topicStructureView(map,ref.topicId);
    if(scope.layout==="timeline")openTimelineEditor({kind:"schedule",mapId:map.id,topicId:scope.rootId});
  });
  ui.on("mind-edit","click",()=>requestTopic());
  const mindGridColumns=required<HTMLSelectElement>("mind-grid-columns");
  ui.on("mind-grid-columns","change",()=>{
    const ref=mind.selected??gridOwner(),map=ref&&getMap(editor,ref.mapId);
    if(!ref||!map||lockControlsBusy()||textOverlay.active||editor.isLocked(map.id)||editor.isHidden(map.id))return;
    const scope=topicStructureView(map,ref.topicId);
    if(scope.layout!=="grid"||lite())return;
    const columns=mindGridColumns.value?Number(mindGridColumns.value):undefined;
    const next=scope.rootId===map.rootId?withMindStructureOption(map,"gridColumns",columns):
      withBranchOption(map,scope.rootId,"gridColumns",columns);
    if(next&&next!==map&&editor.commitEdit({label:"修改网格列数",patches:[{op:"putObject",value:next}]},editor.generation))
      revealMindLayout(ref);
  });
  ui.on("mind-outline","click",()=>openMindOutline(mind.selected));
  ui.on("mind-fold","click",()=>{
    const ref=mind.selected;
    if(ref&&foldTopic(editor,ref))revealMindTopic(ref);
  });
  for(const event of ["pointerover","focusin","pointerout","focusout"] as const)listen(root,event,e=>{
    const trigger=e.target instanceof Element&&e.target.closest('#mind-summary-add,[data-menu-key="mind-summary-add"]');
    if(trigger&&!(e.relatedTarget instanceof Node&&trigger.contains(e.relatedTarget)))
      summaries.preview(event==="pointerover"||event==="focusin");
  });
  ui.on("mind-done","click",()=>{exitMind();canvas.focus({preventScroll:true});});
}
function refreshMind(){
  updateSelectionControls();updateChrome();invalidate();
  if(mind.selected)avoidMindControls(mind.selected);
}
// Selection mounts extra tools and may open a side panel. Keep the topic
// stationary unless one of those surfaces actually covers it.
function avoidMindControls(ref:TopicRef){
  if(android||outlineEditor.active||!desktop&&!compactProperties.matches)return;
  requestAnimationFrame(()=>{
    if(lifetime.signal.aborted||mind.selected?.mapId!==ref.mapId||mind.selected.topicId!==ref.topicId||
      mind.pointer||editor.busy||textOverlay.active||outlineEditor.active)return;
    const dock=required("mind-tools").getClientRects()[0];
    const panel=mindPanel.getClientRects()[0];
    const views=outlineEditor.root.getClientRects()[0];
    if(!dock&&!panel&&!views)return;
    const map=getMap(editor,ref.mapId),row=map&&topicBox(mind.displayMap(map),ref.topicId);
    if(!row)return;
    const rect=viewport.getBoundingClientRect(),bounds=boxBounds(row.box);
    const a=worldToScreen(bounds.min,editor.camera),b=worldToScreen(bounds.max,editor.camera);
    const box={left:rect.left+a.x,right:rect.left+b.x,top:rect.top+a.y,bottom:rect.top+b.y};
    let x=0,y=0;
    if(panel&&overlapsArea(box,panel)){
      const room=box.right-box.left+24;
      if(panel.left-rect.left>=room)x=panel.left-24-box.right;
      else if(rect.right-panel.right>=room)x=panel.right+24-box.left;
    }
    for(const row of [views,dock]){
      if(row&&overlapsArea({left:box.left+x,right:box.right+x,top:box.top+y,bottom:box.bottom+y},row))
        y=row.bottom+8-box.top;
    }
    if(x||y)editor.pan({x,y});
  });
}
function armMind(active:boolean){
  if(textOverlay.active)return;
  if(active){
    stickers.dismiss();formatBar.close();creationLayout=DEFAULT_MIND_LAYOUT;useMindExample=false;refreshMindCreation();
  }
  setInkMode(false);
  armText(false);setFlowMode();editor.cancel();editor.setTool("select");
  mind.armCreate(active);dismissCanvasPanel();refreshMind();
}
function exitMind(){
  if(!mind.active&&!mind.armed&&!mind.pointer)return;
  mind.reset();refreshMind();
}
function enterMind(ref:TopicRef){
  if(outlineEditor.active&&ref.mapId===editor.selection){outlineEditor.select(ref.topicId);return;}
  setInkMode(false);
  setFlowMode();armText(false);editor.setTool("select");
  if(mind.focus(ref.mapId,ref.topicId)){dismissCanvasPanel();refreshMind();canvas.focus({preventScroll:true});}
}
const outlineDialog=required<HTMLDialogElement>("mind-outline-dialog"),outlineText=required<HTMLTextAreaElement>("mind-outline-text");
// A dialog needs an explicit choice. Escape (or Android Back) must neither
// discard a draft nor perform an import, a deletion or a date change.
function protectDialogDraft(dialog:HTMLDialogElement|null,status:string,hint:string,dirty?:()=>boolean){
  if(!dialog)return;
  let initial:{field:HTMLInputElement|HTMLTextAreaElement;value:string}[]=[];
  if(!dirty)listen(dialog,"beforetoggle",()=>{
    if(dialog.open)return;
    const fields=dialog.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>("input,textarea");
    initial=Array.from(fields,field=>({field,value:field.value}));
  });
  listen(dialog,"cancel",event=>{
    const changed=dirty?dirty():initial.some(({field,value})=>field.value!==value);
    if(!changed)return;
    event.preventDefault();
    ui.patch(status,{caption:hint});
  });
  const clearHint=()=>{if(ui.control(status).read().caption===hint)ui.patch(status,{caption:""});};
  listen(dialog,"input",clearHint);
  listen(dialog,"submit",clearHint);
  listen(dialog,"close",clearHint);
}
protectDialogDraft(outlineDialog,"mind-outline-status",tr("大纲尚未导入。请点「导入」或「取消」。"),()=>outlineText.value!=="");
protectDialogDraft(timelineDialog,"mind-timeline-status",tr("输入尚未确认。请点「确定」或「取消」。"),
  ()=>!!timelineDialog.querySelector('[data-dirty="true"]'));
let outlineTarget:{ref?:TopicRef;generation:symbol;map?:MindMap}|undefined;
const outlinePreview=required("mind-outline-preview");
function previewOutlinePaste(){
  outlinePreview.hidden=true;
  if(!outlineTarget?.ref||!outlineText.value.trim())return;
  try{
    const rows=parseTopicOutline(outlineText.value),depths:number[]=[];
    const preview=rows.slice(0,60).map(({text,parent},i)=>{
      const level=depths[i]=parent===undefined?0:depths[parent]+1;
      return "  ".repeat(level)+"• "+text.replace(/\n/g," ↵ ");
    });
    if(preview.length<rows.length)preview.push("…");
    const {map,ref}=outlineTarget;
    outlinePreview.textContent=tr("粘为「")+map!.topics[ref.topicId].text.slice(0,32)+tr("」的下级大纲 · ")+rows.length+tr(" 个主题\n")+preview.join("\n");
  }catch(error){outlinePreview.textContent=error instanceof Error?error.message:tr("无法识别大纲");}
  outlinePreview.hidden=false;
}
listen(outlineText,"input",previewOutlinePaste);
function openMindOutline(ref?:TopicRef,initial=""){
  if(lockControlsBusy()||textOverlay.active||outlineDialog.open||ref&&(editor.isLocked(ref.mapId)||editor.isHidden(ref.mapId)))return;
  const map=ref&&getMap(editor,ref.mapId);
  if(ref&&(!map||!Object.hasOwn(map.topics,ref.topicId)))return;
  outlineTarget={ref,generation:editor.generation,map};outlineText.value=initial;ui.patch("mind-outline-status",{caption:""});
  required("mind-outline-submit").textContent=initial?tr("粘为下级大纲"):tr("导入");
  previewOutlinePaste();
  formatBar.close();outlineDialog.showModal();outlineText.focus();
}
listen(outlineDialog,"close",()=>{
  if(outlineDialog.open)return;
  const target=outlineTarget;outlineTarget=undefined;outlinePreview.textContent="";outlineText.value="";
  if(target?.generation!==editor.generation)return;
  if(outlineEditor.active)outlineEditor.focus();else canvas.focus({preventScroll:true});
});
listen(required("mind-outline-form"),"submit",event=>{
  if((event.submitter as HTMLButtonElement|null)?.value==="cancel")return;
  event.preventDefault();
  if(!outlineTarget||outlineTarget.generation!==editor.generation||lockControlsBusy())return;
  const {ref}=outlineTarget;
  if(ref&&outlineTarget.map!==getMap(editor,ref.mapId)){
    ui.patch("mind-outline-status",{caption:tr("脑图已变化，请重新选择粘贴位置。")});return;
  }
  try{
    const imported=importTopicOutline(editor,outlineText.value,screenToWorld({x:unobstructedCenter(),y:height/2},editor.camera),ref,
      mind.armed?creationLayout:undefined);
    if(!imported){ui.patch("mind-outline-status",{caption:tr("当前节点无法导入主题。")});return;}
    outlineDialog.close();
    if(!ref)fit();
    if(outlineEditor.active)outlineEditor.select(imported.topicId);else enterMind(imported);
  }catch(error){ui.patch("mind-outline-status",{caption:error instanceof Error?error.message:String(error)});}
});
ui.on("mind-gantt","click",()=>{
  const id=editor.selection,map=id&&getMap(editor,id);
  if(map)openGantt(map);
});
function expandChart(item:ChartObject){
  const raw=editor.doc.objects[item.id];
  if(!isChart(raw))return;
  if(isGantt(raw)&&raw.interaction.command==="script")openInteractions(false,"gantt",raw.id);
  else openGantt(chartFor(editor,raw));
}
function openBoardGantt(point:Point,control?:import("../core/interactions.ts").Interaction,id?:string,task?:import("../core/interactions.ts").Reference){
  const view=id?editor.doc.objects[id]:undefined;
  if(id&&!isGantt(view))return;
  const chart=isGantt(view)?chartFor(editor,view):projectBoardChart(editor.doc,editor.hiddenIds,undefined,control,point);
  openGantt(chart,false,task&&taskKey(task));
}
function openGantt(map:GanttSource,resolve=false,initial?:string){
  const {id}=map;
  const binding=map.kind==="gantt"?boardSource(map):undefined;
  if((map.kind==="gantt"?!currentChart(editor,map):editor.doc.objects[id]!==map)||
     !binding&&(editor.selection!==id||editor.selectedIds.length!==1)||id&&editor.isHidden(id)||
    lockControlsBusy()||textOverlay.active||closingDesktop||flow.working||ganttDialog.open)return;
  formatBar.close();dismissArrange();
  const generation=editor.generation;
  present(()=>ui.gantt.set({map,generation,resolve,picture:viewNodeOriginal,
    initial:initial??(map.kind==="mindmap"?focusedMapTopic(map)?.topicId:id===editor.selection?ganttSelection.current?.id:undefined),
    locked:map.kind==="gantt"?!canEditChart(editor,map):editor.isLocked(id)||!!editor.groupAt(id),
    editable:binding?key=>{
      const chart=ui.gantt.read()?.map;
      return chart?.kind==="gantt"&&canEditChart(editor,chart,key);
    }:undefined,
    canUndo:editor.canUndo,canRedo:editor.canRedo,close:()=>ganttDialog.close(),
    locate:topicId=>{
      if(!ganttDialog.open||editor.generation!==generation)return false;
      if(binding){
        const chart=ui.gantt.read()?.map,ref=chart?.kind==="gantt"&&boardSource(chart)?.refs.get(topicId);
        if(!ref||editor.isHidden(ref.id))return false;
        ganttDialog.close();locateInteraction(ref.id,ref.topicId);return true;
      }
      if(!chooseTreeTopic({mapId:id,topicId}))return false;
      ganttDialog.close();if(outlineEditor.active)outlineEditor.close(true);
      return true;
    },
    history:redo=>{if(!lockControlsBusy()&&ganttDialog.open&&editor.generation===generation)changeHistory(redo);},
    commit:(snapshot,action)=>{
      if(!ganttDialog.open||lockControlsBusy()||closingDesktop)throw new Error("当前无法编辑。");
      return snapshot.kind==="gantt"?commitChart(editor,snapshot,generation,action):commitGantt(editor,snapshot,generation,action);
    },
    save:async()=>{
      if(desktopFiles)return await saveToProjectFile()?"已保存工程":desktopSaveError||"未保存工程";
      await save();return savedHint??(editor.dirty?"未保存工程":"已保存工程");
    },
    download:async(format,content)=>{
      if(choosingDesktopFile||saving||closingDesktop)throw new Error("请等待上一次文件操作完成。");
      const current=ui.gantt.read()?.map;
      if(current?.kind!=="gantt"&&current?.kind!=="mindmap")throw new Error("项目已关闭。");
      const title=(exportFileStem(current.kind==="gantt"?current.title:current.topics[current.rootId].text)||"项目")+" - 甘特图",file=title+"."+format;
      choosingDesktopFile=true;
      try{
        if(windows){
          const bytes=new TextEncoder().encode(content);
          return format==="csv"?await exportToDisk(bytes,"attachment",file):await exportToDisk(bytes,"svg",title);
        }
        return await boardDownloads.download(editor.doc,"gantt:"+id+":"+format+":"+new Date().toDateString(),
          format==="csv"?"text/csv;charset=utf-8":"image/svg+xml",file,()=>content);
      }finally{choosingDesktopFile=false;updateStatus();}
    },
    project:async()=>{await exportProjectFile("archive");return savedHint??"未导出工程";},
  }));
  ganttDialog.showModal();
  ganttDialog.querySelector<HTMLElement>(".gantt-scroll")?.focus({preventScroll:true});
}
function syncGantt(){
  const view=ui.gantt.read();
  if(!view)return;
  const id=view.map.id,item=editor.doc.objects[id],binding=view.map.kind==="gantt"?boardSource(view.map):undefined;
  const map=binding&&!binding.view?(binding.doc===editor.doc&&binding.hidden===editor.hiddenIds?view.map:
    projectBoardChart(editor.doc,editor.hiddenIds,undefined,binding.control,binding.point)):
    isChart(item)?chartFor(editor,item):item;
  if(!map||map.kind!==view.map.kind||view.generation!==editor.generation||id&&editor.isHidden(id)){ganttDialog.close();return;}
  const locked=map.kind==="gantt"?!canEditChart(editor,map):editor.isLocked(id)||!!editor.groupAt(id),{canUndo,canRedo}=editor;
  if(map!==view.map||view.locked!==locked||canUndo!==view.canUndo||canRedo!==view.canRedo)
    ui.gantt.set({...view,map,locked,canUndo,canRedo});
}
listen(ganttDialog,"close",()=>{
  if(ganttDialog.open)return;
  ui.gantt.set(undefined);
  if(outlineEditor.active)outlineEditor.focus();else canvas.focus({preventScroll:true});
});
function openTimelineEditor(target:TimelineTarget|TopicRef&{kind:"schedule"}){
  if(lockControlsBusy()||textOverlay.active||timelineDialog.open||editor.groupAt(target.mapId)||editor.isLocked(target.mapId)||editor.isHidden(target.mapId))return;
  const draft=target.kind==="add"?topicDraft(editor,target,"child"):timelineDraft(editor,target);
  if(!draft)return;
  const {map,topicId}=draft,topic=map.topics[topicId],focused=mind.selected;
  if(target.kind!=="schedule")enterMind(target);
  formatBar.close();
  const current=()=>timelineDialog.open&&!lockControlsBusy()&&!editor.groupAt(map.id);
  const close=()=>timelineDialog.close();
  present(()=>{
    ui.patch("mind-timeline-status",{caption:""});
    if(target.kind==="schedule"){
      ui.timeline.set({kind:"schedule",title:topic.text,rows:scheduleRows(map,topicId),close,
        locate:id=>{
          if(!current()||getMap(editor,map.id)!==draft.before)return false;
          close();return chooseTreeTopic({mapId:map.id,topicId:id});
        },
        save:(changes,additions)=>{
          if(!current()||!finishSchedule(editor,draft,changes,additions))return false;
          close();
          if(additions.length)fit();
          else if(focused)chooseTreeTopic(focused);
          return true;
        }});
    }else{
      const scope=topic.date&&layoutGroups(map,layoutMap(map)).find(group=>group.view.layout==="timeline"&&
        group.rows.some(row=>row.topic.id===topicId&&row.timelineMark!==undefined));
      const peers=scope?scope.rows.filter(row=>row.topic.date===topic.date).map(row=>row.topic):[];
      ui.timeline.set({kind:target.kind,topicId,peers,title:topic.text,date:target.kind==="add"?target.date:topic.date,
        endDate:target.kind==="add"?target.endDate:topic.endDate,close,
        save:(selected,date,endDate,text)=>{
          if(!current()||getMap(editor,map.id)!==draft.before)return false;
          const entry=selected===topicId?draft:peers.some(item=>item.id===selected)&&timelineDraft(editor,{mapId:map.id,topicId:selected});
          if(!entry||!finishTimelineDraft(editor,entry,date,text,endDate))return false;
          close();enterMind({mapId:map.id,topicId:selected});
          const updated=getMap(editor,map.id),row=updated&&topicBox(mind.displayMap(updated),selected);
          if(row)keepTopicVisible(row.box);
          return true;
        }});
    }
  });
  timelineDialog.showModal();
  const field=timelineDialog.querySelector<HTMLInputElement>("#mind-timeline-date, #schedule-search");
  field?.focus();field?.select();
}
listen(timelineDialog,"close",()=>{if(!timelineDialog.open){ui.timeline.set(undefined);canvas.focus({preventScroll:true});}});
// The outline already owns the selection tool. A cursor move need not reset the
// canvas tools or rebuild a hidden property form for every intermediate topic.
function focusOutlineTopic(ref:TopicRef):boolean{
  if(!outlineEditor.active||lockControlsBusy()||editor.selection!==ref.mapId)return false;
  if(mind.selected?.mapId===ref.mapId&&mind.selected.topicId===ref.topicId&&!editor.selectedTopics.size)return true;
  if(!mind.focus(ref.mapId,ref.topicId,true))return false;
  if(mindPanel.hidden)outlinePropertiesPending=true;
  else updateSelectionControls();
  outlineEditor.sync();
  return true;
}
function chooseTreeTopic(ref:TopicRef):boolean{
  if(lockControlsBusy()||editor.selectedIds.length!==1||editor.selection!==ref.mapId||
    editor.isLocked(ref.mapId)||editor.isHidden(ref.mapId)||!Object.hasOwn(getMap(editor,ref.mapId)?.topics??{},ref.topicId))return false;
  paths.cancel();setInkMode(false);setFlowMode();armText(false);editor.setTool("select");
  if(!mind.focus(ref.mapId,ref.topicId,true))return false;
  const map=getMap(editor,ref.mapId)!;
  const target=topicBox(mind.displayMap(map),ref.topicId);
  if(target)keepTopicVisible(target.box);
  refreshMind();return true;
}
function selectedNoteRef():ElementNoteRef|undefined{
  const id=editor.selection;
  if(!id||editor.selectedIds.length!==1||editor.isHidden(id))return;
  const item=objectById(editor.doc,id);
  if(item?.kind==="mindmap"){
    if((editor.selectedTopics.get(id)?.size??0)>1)return;
    return {objectId:id,topicId:focusedMapTopic(item)?.topicId??item.rootId};
  }
  if(item?.kind==="connector"||item?.kind==="shape"&&!isCard(item))return {objectId:id};
}
function noteMenuItem(ref:ElementNoteRef,note?:string):MenuEntry{
  const generation=editor.generation;
  return {key:"element-note",label:note?tr("查看备注…"):tr("添加备注…"),disabled:!note&&editor.isLocked(ref.objectId),run:()=>{
    if(editor.generation===generation)openElementNotes(ref);
    else dismissArrange(true);
  }};
}
function activeNote(){
  const view=ui.elementNotes.read();
  return view?.mode==="edit"?view:undefined;
}
function elementNoteDirty(){
  const view=activeNote();
  return view&&!view.entry.readOnly&&required<HTMLTextAreaElement>("element-note-text").value!==(view.entry.note??"");
}
function focusAfterNote(){
  if(outlineEditor.active)outlineEditor.focus();
  else canvas.focus({preventScroll:true});
}
function notesBlocked(){
  return lockControlsBusy()||closingDesktop||textOverlay.active||flow.working||paths.mode||
    !notesDialog.open&&root.querySelector("dialog[open]");
}
function openBoardNotes(){
  if(notesBlocked())return;
  const generation=editor.generation;
  dismissArrange();formatBar.close();
  present(()=>ui.elementNotes.set({mode:"list",entries:boardNoteEntries(editor),
    open:target=>{if(editor.generation===generation)openElementNotes(target);},
    remove:notes=>{
      if(lockControlsBusy()||!deleteElementNotes(editor,notes,generation))return false;
      openBoardNotes();return true;
    },
  }));
  if(!notesDialog.open)notesDialog.showModal();
  notesDialog.scrollTop=0;
  required("element-note-search").focus({preventScroll:true});
}
function openElementNotes(ref:ElementNoteRef){
  if(notesBlocked()||activeNote()||!editor.isInEditingScope(ref.objectId))return;
  const generation=editor.generation,entry=noteEntry(editor,ref);
  if(!entry||entry.readOnly&&!entry.note)return;
  noteOrigin=outlineEditor.active||notesDialog.open?undefined:elementNoteBubbles.editOrigin(ref);
  const width=noteOrigin?noteOrigin.area.right-noteOrigin.area.left:204;
  noteEditor.style.setProperty("--note-card-width",Math.max(160,Math.min(204,width))+"px");
  dismissArrange();formatBar.close();
  if(notesDialog.open){
    notesDialog.close();
    if(entry.canLocate)locateNotedElement(ref,generation);
  }else if(compactPanels?.matches)dismissCanvasPanel();
  const finish=(action:NoteAction,focus=true)=>{
    const text=action==="delete"?"":field.value;
    if(action!=="cancel"&&!entry.readOnly&&text!==(entry.note??"")&&
      !saveElementNote(editor,ref,text,generation,entry.note)){
      ui.patch("element-note-status",{caption:tr("备注未保存。请复制内容，检查元素和锁定状态后再试。")});
      field.focus({preventScroll:true});return false;
    }
    if(!entry.readOnly)sounds.cue(action==="cancel"?"cancel":action==="delete"?"remove":"finish");
    if(action==="list")openBoardNotes();
    else{
      present(()=>ui.elementNotes.set(undefined));
      if(action==="locate")locateNotedElement(ref,generation);
      if(focus)focusAfterNote();
    }
    updateChrome();invalidate();
    return true;
  };
  present(()=>{
    ui.patch("element-note-status",{caption:""});
    ui.elementNotes.set({mode:"edit",entry,finish});
  });
  const field=required<HTMLTextAreaElement>("element-note-text");
  updateChrome();updateScene();placeOverlay();invalidate();
  field.focus({preventScroll:true});
  if(!entry.readOnly){
    sounds.cue("edit");
    field.setSelectionRange(field.value.length,field.value.length);
  }
}
function locateNotedElement(ref:ElementNoteRef,generation:symbol){
  if(generation!==editor.generation||!noteEntry(editor,ref)?.canLocate)return;
  outlineEditor.close();dismissCanvasPanel();activateSelectionTool();
  locateInteraction(ref.objectId,ref.topicId);
}
function locateInteraction(objectId:Id,topicId?:Id){
  if(!editor.isInEditingScope(objectId)||editor.isHidden(objectId)||!editor.doc.objects[objectId])return;
  let bounds:Rect|undefined;
  if(topicId!==undefined&&mind.focus(objectId,topicId,true)){
    const map=getMap(editor,objectId)!;
    const row=topicBox(mind.displayMap(map),topicId);
    if(row)bounds=boxBounds(row.box);
    refreshMind();
  }else if(topicId===undefined){
    if(!editor.enterGroup(objectId))editor.select(objectId);
    updateScene();
    bounds=projector.selectedBounds([objectId],scenePatch);
  }
  if(bounds)editor.setCamera(fitCanvas([],canvasViewport(true),bounds));
}
listen(notesDialog,"close",()=>{
  if(notesDialog.open||activeNote())return;
  ui.elementNotes.set(undefined);
  focusAfterNote();
});
ui.on("tool-element-notes","click",()=>{
  const ref=selectedNoteRef();
  if(!ref||noteToolState(editor,ref).disabled)return;
  const note=activeNote();
  if(note)note.finish("save");
  else openElementNotes(ref);
});
function requestTopic(relation?:TopicRelation,rootRename=false,fromTree=false,focused=mind.selected,side?:"left"|"right"){
  const map=focused&&getMap(editor,focused.mapId);
  if(!focused||!map||editor.busy||textOverlay.active||mind.pointer)return;
  if(relation==="sibling"&&focused.topicId===map.rootId){
    if(!rootRename)return;
    relation=undefined;
  }
  const draft=topicDraft(editor,focused,relation,undefined,side);
  if(draft)startTopic(draft,fromTree);
}
function topicDraftTarget(draft:TopicDraft):DraftTarget{
  const addition=draft.addition;
  return !draft.before?{kind:"map",id:draft.topicId,mapId:draft.map.id,at:draft.map.origin,layout:draft.map.layout}:
    addition?{id:draft.topicId,mapId:draft.map.id,relativeTo:addition.relativeTo,
      ...(addition.relation==="child"?{kind:"child",...(addition.side?{side:addition.side}:{})} as const:
        {kind:"sibling",...(addition.relation==="sibling-before"?{before:true}:{})} as const)}:
    {kind:"topic",id:draft.topicId,mapId:draft.map.id};
}
function startTopic(draft:TopicDraft,fromTree=false,recovery?:DraftTarget){
  if(reopening||textOverlay.active||draft.generation!==editor.generation||editor.isLocked(draft.map.id))return;
  resetInspectorForCanvas();
  const frame=topicBox(mind.displayMap(draft.map,draft.topicId),draft.topicId);
  if(!frame)return;
  const inline=Boolean(draft.before&&outlineEditor.shows(draft.before));
  if(inline||!desktop&&compactMindPanel.matches)closeMindPanel(false);
  if(!inline){
    const magnified=focusNode(frame.box,frame.fontSize);
    if(!magnified&&!android)keepTopicVisible(frame.box);
  }
  if(!inline&&draft.before&&draft.newTopic&&motionAllowed()&&!viewportPaused)
    motion.topics.transition(mind.displayMap(draft.before),mind.displayMap(draft.map,draft.topicId),performance.now());
  mindDraft=draft;
  const returnPanel=!inline&&fromTree&&panel==="layers";if(returnPanel)dismissCanvasPanel();
  const topic=frame.topic;
  const paint=topicPaint(draft.map,topic,frame);
  const labelBox=topicLabelBox(frame,(draft.map.scale??1)*(draft.map.boardTransform?.scale??1));
  const item:TextObject={...labelBox,kind:"text",id:topic.id,
    text:topic.text,fontFamily:topic.appearance?.fontFamily,fontSize:frame.fontSize,color:paint.textColor,align:paint.align};
  function layout(value:string):Box{
    const map=withTopicInput(draft.map,draft.topicId,value,draft.newTopic);
    if(mindDraft&&motion.topics.liveRows(map.id)&&motionAllowed()&&!viewportPaused)
      motion.topics.transition(mindDraft.map,mind.displayMap(map,draft.topicId),performance.now());
    mindDraft={...draft,map};
    const row=topicBox(mind.displayMap(map,draft.topicId),draft.topicId);
    if(row&&!android)keepTopicVisible(row.box);
    invalidate();return row?topicLabelBox(row,(map.scale??1)*(map.boardTransform?.scale??1)):labelBox;
  }
  const target=topicDraftTarget(draft);
  textOverlay.show(item,(text,follow,outside)=>{
    endNodeFocus();
    const shown=mindDraft?.map;
    mindDraft=undefined;
    if(!inline&&text===undefined&&shown&&draft.before&&motionAllowed()&&!viewportPaused)
      motion.topics.transition(shown,draft.before,performance.now());
    if(!outside&&returnPanel&&draft.generation===editor.generation)setPanel("layers");
    if(text!==undefined&&!(inline&&draft.newTopic&&!text.trim())){
      let done:boolean;committingTopic=shown;
      try{done=finishTopicDraft(editor,draft,text);}finally{committingTopic=undefined;}
      const map=getMap(editor,draft.map.id);
      if(done||(!draft.newTopic&&map))mind.focus(draft.map.id,draft.topicId,inline);
      if(follow&&map&&(done||!draft.newTopic)&&!(follow==="sibling"&&draft.topicId===map.rootId)){
        refreshMind();requestTopic(follow,false,fromTree);return;
      }
    }
    refreshMind();
    if(!outside){
      if(inline&&outlineEditor.active)outlineEditor.focus();
      else if(fromTree&&draft.generation===editor.generation&&topicTree)topicTree.restoreFocus();else canvas.focus({preventScroll:true});
    }
  },{kind:"topic",fill:paint.fill,darkFill:paint.darkFill,darkColor:paint.darkColor,weight:topicTier(frame.depth).weight,layout,
    present:()=>{
      const rows=motion.topics.liveRows(draft.map.id),row=rows&&topicBox(draft.map,draft.topicId,rows);
      return row?topicLabelBox(row,(draft.map.scale??1)*(draft.map.boardTransform?.scale??1)):undefined;
    }},draft.newTopic,recovery??target,inline?outlineEditor.mount(draft):undefined);
  updateChrome();placeOverlay();invalidate();
}
function revealMindLayout(ref:TopicRef){
  const map=getMap(editor,ref.mapId);
  if(!map||outlineEditor.active)return;
  // Measure after the new tools have mounted. A changed layout may extend
  // behind the sidebar even when the same tree previously fit on screen.
  requestAnimationFrame(()=>{
    if(lifetime.signal.aborted||outlineEditor.active||editor.busy||map!==getMap(editor,map.id)||editor.selection!==map.id)return;
    const group=projector.group(map.id);
    if(!group)return;
    const zoom=editor.camera.zoom;
    const fitted=fitCanvas([group],canvasViewport(),undefined,editor.camera);
    if(fitted.zoom<=zoom&&fitted.zoom>=Math.min(.45,zoom*.5)){
      editor.setCamera(fitted);return;
    }
    // A very large map would become unreadable at full fit. Keep the edited
    // branch and its first visible child together when they fit at this scale.
    const shown=mind.displayMap(map),row=topicBox(shown,ref.topicId);
    const first=row&&!row.topic.collapsed&&row.topic.childIds[0];
    const child=first&&topicBox(shown,first);
    if(row&&child){
      const {min,max}=mergeBounds(boxBounds(row.box),boxBounds(child.box));
      if((max.x-min.x)*zoom<unobstructedWidth()-unobstructedLeft()-48&&(max.y-min.y)*zoom<height-205){
        keepTopicVisible({at:min,width:max.x-min.x,height:max.y-min.y,rotation:0},24,80);return;
      }
    }
    revealMindTopic(ref);
  });
}
function revealMindTopic(ref:TopicRef){
  if(outlineEditor.active)return;
  const map=getMap(editor,ref.mapId),row=map&&topicBox(mind.displayMap(map),ref.topicId);
  if(row)keepTopicVisible(row.box,38,76);
}
function keepTopicVisible(box:Box,padding=24,top=padding){
  const {min,max}=boxBounds(box);
  const position=worldToScreen(min,editor.camera);
  const zoom=editor.camera.zoom,bottom=height-151;
  const right=unobstructedWidth()-padding;
  // A growing topic can exceed the viewport. Let its editor scroll without alternating between edges.
  const shift=(start:number,size:number,limit:number,near=padding)=>{
    const far=limit-size*zoom;
    return Math.max(Math.min(near,far),Math.min(start,Math.max(near,far)))-start;
  };
  const x=shift(position.x,max.x-min.x,right,unobstructedLeft()+padding);
  if(compactProperties.matches&&!android){
    const dock=required("mind-tools").getClientRects()[0];
    if(dock){
      const rect=viewport.getBoundingClientRect(),left=rect.left+position.x+x;
      if(left<dock.right&&left+(max.x-min.x)*zoom>dock.left)top=Math.max(top,dock.bottom+8-rect.top);
    }
  }
  const y=shift(position.y,max.y-min.y,bottom,top);
  if(x||y)editor.pan({x,y});
}
function changeTopicCompletion(ref:TopicRef,complete:boolean){
  if(lockControlsBusy()||textOverlay.active||mindDraft||!setTopicCompletion(editor,ref,complete))return;
  formatBar.close();if(outlineEditor.active)outlineEditor.focus();else canvas.focus({preventScroll:true});
}
function deleteFocusedTopic(current=mind.selected){
  if(!current||lockControlsBusy())return;
  if(outlineEditor.active){outlineEditor.remove();return;}
  const map=getMap(editor,current.mapId);
  if(map?.rootId===current.topicId){
    if(editor.selectedIds.length===1&&editor.selection===map.id){
      if(desktop){
        exitMind();editor.select(map.id);refreshMind();
        clipboardStatus(tr("已选择整图。再次按删除键将删除整张脑图。"));
      }else deleteBoardSelection(editor);
    }
    return;
  }
  const parent=deleteTopic(editor,current);
  if(parent){mind.focus(current.mapId,parent);refreshMind();}
}
function focusAncestor(ref:TopicRef,root:boolean){
  const map=getMap(editor,ref.mapId);
  if(!map)return;
  const topicId=root?map.rootId:parentIndex(map).get(ref.topicId);
  if(topicId&&mind.focus(map.id,topicId)){
    revealMindTopic({mapId:map.id,topicId});refreshMind();canvas.focus({preventScroll:true});
  }
}
function adjustTopicLevel(ref:TopicRef,indent:boolean){
  if(changeTopicLevel(editor,ref,indent)){
    mind.focus(ref.mapId,ref.topicId);revealMindTopic(ref);refreshMind();
  }
}
function navigateTopic(key:string):boolean{
  const focused=singleTopicSelection();
  if(!focused)return false;
  const target=!lockControlsBusy()&&mind.navigate(key,focused);
  if(target){
    keepTopicVisible(target);
    refreshMind();
  }
  return true;
}

let desktopSaveTask:Promise<boolean>|undefined;
let thumbnails=false,refreshThumbnail=false;
function previewArchive(doc:BoardDocument,archive:Promise<Blob>){
  return thumbnails&&!desktopEncrypted?withBoardThumbnail(archive,doc,editor.hiddenIds,id=>imageCache.get(id)):archive;
}
type SavedResources=Readonly<{count:number;revision:number;timerRevision:number;thumbnails:boolean}>;
let checkpointed:Readonly<{fileId?:string;draftId:string;parent?:Blob;revision:number;doc:BoardDocument;assets:AssetVault;assetRevision:number;
  timerRevision:number;names:ProjectNames;receipt:string|null;archive:Blob}>|undefined;
const savedResources=(assets:AssetVault):SavedResources=>({count:editor.doc.order.length,revision:assets.revision,timerRevision,thumbnails});
function currentView(){return fitPending?pendingView:captureView(boardCamera(),width,height);}
function projectMetadata(names:ProjectNames){
  return {title:names.title,view:names.view,largeAssets:names.largeAssets};
}
// Preparing a save (including the native path picker) must not change the
// bound board or invalidate its checkpoint if the user cancels.
function desktopSaveNames(writingContent:boolean):ProjectNames{
  // A local or fit-only session must preserve the author's embedded view.
  if(preference("boardView")!=="file"||fitPending)return projectNames;
  const view=currentView(),previous=projectNames.view;
  if(!view)return projectNames;
  // Do not convert an untouched older board just because it was fitted on open.
  if(sameView(view,previous)||!writingContent&&!previous&&sameView(view,openingView))return projectNames;
  return {...projectNames,view};
}
function hasPendingDesktopView(){
  return Boolean(desktopFileId&&!desktopDiskState&&desktopSaveNames(false)!==projectNames);
}
function currentCheckpoint(fileId:string|undefined,doc:BoardDocument,assets:AssetVault,names:ProjectNames){
  if(checkpointed&&checkpointed.fileId===fileId&&checkpointed.draftId===desktopDraftId&&checkpointed.parent===archiveParent()&&
    checkpointed.revision===editor.history.revision&&checkpointed.doc===doc&&checkpointed.timerRevision===timerRevision&&
    checkpointed.assets===assets&&checkpointed.assetRevision===assets.revision&&checkpointed.names===names)
    return checkpointed;
}
const desktopNodeName=()=>desktopEncrypted?undefined:desktopNamingNode(editor.doc,desktopNamingId,desktopConfirmedNode)?.name;
function acceptDesktopSave(result:DesktopSavedProject,generation:symbol,revision:number,mode:DesktopSaveMode,suggestedName:string,resources?:SavedResources,archive?:Blob){
  if(result.encrypted)setProtectedBoard(true);
  rememberArchive(archive);
  if(result.versionWarning)warnVersion(result.versionWarning);
  desktopSavedCount=resources?.count??editor.doc.order.length;
  desktopPublished=archive??desktopPublished;
  if(!desktopFileId)desktopDraftId=allocateId("draft");
  setDesktopFileId(result.fileId);
  externalFiles.saved(result.filePath);
  if(mac&&archive&&!desktopEncrypted)void versionLibrary?.save(versionSource({doc:editor.doc,names:{...projectNames,fileName:result.fileName}}),archive).catch(versionFailure);
  resetDesktopDiskState();
  checkpointed=undefined;
  if(mode!=="current"){
    if(!result.renameError){
      desktopAutoNamed=mode==="automatic";
      desktopAutomaticName=desktopAutoNamed?suggestedName:undefined;
    }
    const failure=mode==="rename"?tr("改名失败"):tr("自动改名失败");
    desktopRenameHint=result.renameError?tr("已保存到 ")+(result.filePath||result.fileName)+" · "+failure+" · "+result.renameError:undefined;
  }
  projectNames={...projectNames,fileName:result.fileName};
  desktopSaveError=undefined;
  if(revision===editor.history.revision&&!activeDraft()&&(!resources||resources.timerRevision===timerRevision)){
    desktopChanged=false;savedHint=undefined;
    if(practice){
      practice.savedDocument=editor.doc;
      ui.patch("practice-saved-path",{caption:result.filePath||result.fileName});
    }
  }
  // A settings change can land while an earlier automatic write is still in flight.
  refreshThumbnail=Boolean(!desktopEncrypted&&resources&&resources.thumbnails!==thumbnails);
  if(refreshThumbnail)desktopEdited();
  updateProjectHeading();editor.markSaved(generation,revision);
  if(practice?.visible)updateChrome();
}
function publishDesktopCheckpoint(){
  const fileId=desktopFileId;
  if(!fileId||!desktopChanged||lifetime.signal.aborted)return;
  const selected=currentCheckpoint(fileId,editor.doc,vault,projectNames),receipt=selected?.receipt;
  if(!receipt)return;
  if(desktopDiskState||choosingDesktopFile||desktopLabelDraft?.matches(":focus")||
    canvasBlockers().some(reason=>reason!=="PATH_TOOL"&&reason!=="INSPECTOR_FOCUS"))return "busy";
  if(protectingEmpty()){
    if(!clearDialogActive&&!document.hidden&&!root.querySelector("dialog[open]"))void saveToProjectFile();
    return;
  }
  const generation=editor.generation,revision=editor.history.revision;
  const resources=savedResources(vault);
  // Publish only this draft-free checkpoint. Native code verifies both disk versions before replacing the file.
  return saveDesktopProject(undefined,fileId,"","current",{checkpoint:receipt,emptyBoard:!editor.doc.order.length}).then(result=>{
    if(lifetime.signal.aborted||generation!==editor.generation||desktopFileId!==fileId)return;
    if(!result)throw new Error(tr("未能写入当前工程。"));
    acceptDesktopSave(result,generation,revision,"current","",resources,selected.archive);
  });
}
async function writeDesktopCheckpoint():Promise<string|null>{
  const generation=editor.generation,revision=editor.history.revision,source=editor.doc,doc=projectSnapshot();
  const fileId=desktopFileId,draftId=desktopDraftId,draft=localDraft(),parent=archiveParent();
  if(desktopChanged)projectNames=desktopSaveNames(true);
  const names=projectNames,assets=vault;
  const resources=savedResources(assets);
  function acceptCheckpoint(result:Awaited<ReturnType<typeof checkpointDesktop>>,archive:Blob){
    if(generation===editor.generation&&fileId===desktopFileId&&draftId===desktopDraftId&&resources.thumbnails===thumbnails){
      checkpointed=result.warning?undefined:{fileId,draftId,parent,revision,doc:source,assets,assetRevision:resources.revision,
        timerRevision:resources.timerRevision,names,receipt:result.checkpoint,archive};
    }
    return result.warning;
  }
  const checkpoint=async()=>{
    const same=timers?.advancing()?undefined:currentCheckpoint(fileId,source,assets,names);
    // A failed write can still replace the native journal. A receipt is
    // reusable only after the latest attempt has been acknowledged.
    checkpointed=undefined;
    if(fileId&&!desktopEncrypted&&same){
      try{return acceptCheckpoint(await checkpointDesktop(undefined,fileId,draftId,draft),same.archive);}
      catch{checkpointed=undefined;}
    }
    // Untitled drafts and failed journal updates still send a complete ZIP.
    // A text composition change only needs a new draft envelope.
    if(same&&!desktopEncrypted&&!thumbnails)return acceptCheckpoint(await checkpointDesktop(same.archive,fileId,draftId,draft),same.archive);
    // A manifest-only tail cannot rotate historical assets. Keep the last
    // published archive as the parent until this exact receipt is committed.
    const archive=await previewArchive(doc,projectDownload(doc,assets,fileId?projectMetadata(names):names,"archive",lifetime.signal,undefined,parent));
    return acceptCheckpoint(await checkpointDesktop(archive,fileId,draftId,draft),archive);
  };
  const nodeName=desktopNodeName();
  const needsName=Boolean(nodeName&&(!fileId&&revision>0||desktopAutoNamed&&nodeName!==desktopAutomaticName));
  if(!desktopChanged&&!needsName)return null;
  if(desktopDiskState||(chooseFirstPath&&!fileId)||!needsName||!nodeName||draft||desktopLabelDraft?.matches(":focus")||saving||closeMode!=="desktop")return checkpoint();
  try{
    const snapshot=!fileId&&hasReferences(doc)?rebaseReferences(doc,externalFiles.base,await externalFiles.desktop()):doc;
    const archive=await previewArchive(snapshot,projectDownload(snapshot,assets,projectMetadata(names),"archive",lifetime.signal,undefined,archiveParent()));
    checkpointed=undefined;
    const result=await saveDesktopProject(archive,fileId,nodeName,"automatic",{emptyBoard:!doc.order.length});
    if(!result)throw new Error(tr("未能保存到桌面。"));
    if(!lifetime.signal.aborted&&generation===editor.generation)acceptDesktopSave(result,generation,revision,"automatic",nodeName,resources,archive);
    return null;
  }catch(error){
    return await checkpoint()??(error instanceof Error?error.message:String(error));
  }
}

// Automatic publication, manual save, switching and close all use the same
// last published count. A recovered draft cannot redefine that baseline.
async function resolveClearedBoard(){
  if(clearDialogActive)return "cancel";
  clearDialogActive=true;
  const dialog=required<HTMLDialogElement>("desktop-confirm-clear");
  const {generation,doc}=editor;
  try{
    required("desktop-clear-count").textContent=String(desktopSavedCount);
    const choice=await chooseDialog(dialog,lifetime.signal);
    if(lifetime.signal.aborted||editor.generation!==generation||doc!==editor.doc||!protectingEmpty())return "cancel";
    if(choice==="restore"){
      const source=desktopPublished??archiveBase;
      if(!source)throw new Error(tr("请重新打开原工程。"));
      const project=await readProjectForOpen(source,lifetime.signal);
      if(editor.generation!==generation||doc!==editor.doc||lifetime.signal.aborted)return "cancel";
      if(!project.document.order.length||project.rescueIssues?.length)throw new Error(tr("请重新打开原工程。"));
      adopt(project,true,projectNames,undefined,desktopFileId);
      archiveBase=source;desktopPublished=source;
      desktopEdited();
      showCanvasNotice(tr("已恢复上次保存的内容"));
    }
    return choice==="clear"||choice==="copy"?choice:"cancel";
  }catch(error){showCanvasNotice(String(error));return "cancel";}
  finally{clearDialogActive=false;}
}

type DesktopSaveRequest=Exclude<DesktopSaveMode,"rename">|{rename:string};
function desktopSaveTarget(mode?:DesktopSaveRequest):DesktopSaveMode{
  const preference=readDesktopCloseMode();
  const policy=chooseFirstPath&&!desktopFileId||preference==="local"?"choose":preference;
  const automatic=policy==="desktop"&&desktopDiskState!=="deleted"&&(desktopAutoNamed||!desktopFileId);
  return typeof mode==="object"?(desktopFileId?"rename":policy):mode??(automatic?"automatic":desktopFileId?"current":policy);
}
function desktopSavePlan(target:DesktopSaveMode,mode?:DesktopSaveRequest){
  const names=desktopSaveNames(true);
  const revision=editor.history.revision,nodeName=desktopNodeName();
  const fallbackName=(!desktopFileId&&desktopFileStem(noteName(editor.doc)||""))||projectNames.fileName?.replace(/\.(mgcanvas|json)$/i,"")||projectNames.title||tr("未命名");
  const suggestedName=typeof mode==="object"?mode.rename:
    desktopFileId?(target==="automatic"?nodeName??"":fallbackName):chooseFirstPath?fallbackName:nodeName??fallbackName;
  const boundTarget=desktopDiskState!=="deleted"&&(target==="current"||target==="automatic"||target==="rename");
  const fileId=desktopFileId,assets=vault,resources=savedResources(assets);
  return {names,revision,suggestedName,boundTarget,fileId,assets,resources};
}
function saveArchiveSource(target:DesktopSaveMode,boundTarget:boolean,fileId:string|undefined,assets:AssetVault,names:ProjectNames,prepared?:string){
  const advancing=timers?.advancing();
  const unchanged=Boolean(fileId&&!advancing&&!desktopChanged&&names===projectNames&&boundTarget&&!refreshThumbnail);
  const selected=fileId&&!advancing?currentCheckpoint(fileId,editor.doc,assets,names):undefined;
  const receipt=!unchanged&&boundTarget?selected?.receipt??undefined:undefined;
  // Save As always sends a full archive. Only a matching, already verified
  // checkpoint is reusable, and only when no preview needs to be painted.
  const reuseCopy=target==="choose"&&!prepared&&!desktopEncrypted&&!thumbnails;
  let archive=receipt||reuseCopy?selected?.archive:undefined;
  if(receipt)checkpointed=undefined;
  return {unchanged,receipt,archive};
}
function saveToProjectFile(mode?:DesktopSaveRequest,
    {reason,closeSignal}:{reason?:"switching"|"shutdown";closeSignal?:AbortSignal}={}):Promise<boolean>{
  if(desktopSaveTask)return desktopSaveTask;
  if(storageRead==="checking"||reopening&&reason!=="switching"||saving||importsBusy()||textOverlay.active||ink.drawing)return Promise.resolve(false);
  const generation=editor.generation;
  // Only an explicit save or a confirmed path choice may undo an external deletion.
  const recreateMissing=Boolean(desktopFileId&&!reason&&(!closeSignal||mode==="choose"));
  saving++;savedHint=undefined;desktopSaveError=undefined;updateStatus();
  function saveCancelled(){
    return lifetime.signal.aborted||closeSignal?.aborted||generation!==editor.generation;
  }
  function saveFailed(error:unknown){
    if(generation===editor.generation){
      desktopSaveError=tr("保存失败 · ")+(error instanceof Error?error.message:String(error));
      if(desktopFileId&&desktopChanged&&!checkpointed&&!desktopAutosave?.pending)desktopAutosave?.changed();
    }
  }
  function finishSave(result:DesktopSavedProject|null,names:ProjectNames,revision:number,target:DesktopSaveMode,
      suggestedName:string,resources:SavedResources,archive?:Blob){
    if(lifetime.signal.aborted||generation!==editor.generation)return false;
    if(!result){savedHint=tr("已取消选择保存位置");return false;}
    projectNames={...projectNames,view:names.view};
    acceptDesktopSave(result,generation,revision,target,suggestedName,resources,archive);
    if(!mac&&!reason&&!closeSignal)sounds.cue("save");
    if(!desktopChanged)desktopAutosave?.reset();
    return true;
  }
  function requiresDesktopPath(target:DesktopSaveMode,fileId:string|undefined){
    return !fileId&&(target==="automatic"||target==="desktop");
  }
  desktopSaveTask=(async()=>{
    try{
      // A current-file write stages its own recovery. An interactive picker
      // still needs a checkpoint in case it is left open or cancelled.
      await desktopAutosave?.waitForWrite();
      if(lifetime.signal.aborted||generation!==editor.generation)return false;
      if(protectingEmpty()&&mode!=="choose"){
        if(reason==="shutdown")return false;
        const decision=await resolveClearedBoard();
        if(decision==="cancel"||closeSignal?.aborted)return false;
        if(decision==="copy")mode="choose";
      }
      const target=desktopSaveTarget(mode);
      if(target==="choose"&&reason!=="shutdown")await desktopAutosave?.flush();
      if(saveCancelled())return false;
      const {names,revision,suggestedName,boundTarget,fileId,assets,resources}=desktopSavePlan(target,mode);
      let doc=projectSnapshot(),prepared:string|undefined;
      if(hasReferences(doc)){
        await externalFiles.ready();
        if(target==="choose"){
          const dest=await externalFiles.prepare(suggestedName,false,true);
          if(!dest)return false;
          prepared=dest.id;
          doc=projectSnapshot(dest.path);
        }else if(requiresDesktopPath(target,fileId))doc=projectSnapshot(await externalFiles.desktop());
        if(generation!==editor.generation||revision!==editor.history.revision)return false;
      }
      const emptyBoard=!doc.order.length;
      const source=saveArchiveSource(target,boundTarget,fileId,assets,names,prepared);
      const {unchanged,receipt}=source;
      let archive=source.archive;
      let result:DesktopSavedProject|null=null;
      if(unchanged||receipt){
        result=await saveDesktopProject(undefined,fileId,suggestedName,target,{checkpoint:receipt,recreateMissing,emptyBoard});
      }
      if(!result){
        archive??=await previewArchive(doc,projectDownload(doc,assets,projectMetadata(names),"archive",lifetime.signal,undefined,prepared?undefined:archiveParent()));
        // Cancelling a slow close during preparation must not open a picker later.
        if(closeSignal?.aborted)return false;
        if(target!=="choose")checkpointed=undefined;
        result=desktopEncrypted&&target==="choose"?await writeProtectedProject(archive,"copy",emptyBoard,prepared):
          await saveDesktopProject(archive,fileId,suggestedName,target,{recreateMissing,emptyBoard,prepared});
      }
      return finishSave(result,names,revision,target,suggestedName,resources,archive);
    }catch(error){
      saveFailed(error);
      return false;
    }finally{
      desktopSaveTask=undefined;saving--;desktopAutosave?.schedule();updateStatus();
    }
  })();
  return desktopSaveTask;
}

async function preserveDesktopBeforeOpen():Promise<boolean>{
  checkpointClocks();
  const viewChanged=hasPendingDesktopView();
  let saved=false;
  if(desktopFileId&&!desktopDiskState&&(desktopChanged||viewChanged)){
    const guarded=protectingEmpty();
    saved=await saveToProjectFile(undefined,{reason:"switching"});
    if(!saved&&guarded)return false;
    // A pan alone has no autosave checkpoint to fall back on.
    if(!saved&&viewChanged&&!desktopChanged)throw new Error(desktopSaveError??tr("未能写入当前工程。"));
  }
  if(!saved&&!await desktopAutosave!.flush())return false;
  // A failed switch must not evict the previous local view in file mode.
  if(desktopFiles&&desktopFileId)await rememberDesktop(currentView());
  return true;
}

function confirmLocalSave(){
  // Guard the shortcut as well as the button. A slow or unreadable initial
  // snapshot must never be overwritten with the starter board.
  if(reopening||textOverlay.active||ink.drawing||!canSaveLocally())return;
  const target=writeSlot();if(!target)return;
  const seed=target!=="fallback"&&activeCopy!==target;
  const seedMessage=localCopyPrompt(target);
  if(seed&&(saving||!window.confirm(seedMessage)))return;
  if(!seed&&unopenedLocalBoard&&(saving||!window.confirm(tr("保存当前画板会覆盖尚未打开的本地画板。仍要覆盖吗？"))))return;
  return {target,seed};
}
function localCopyPrompt(target:CopySlot){
  return target==="summaries"?tr("另建脑图概要副本？原有画板会保留。"):
    target==="timer"?tr("另建计时器副本？原有画板会保留。"):
    target==="gantt"?tr("另建任务画板副本？原有画板会保留。"):
    target==="calendar"||target==="holidays"?tr("另建日历副本？原有画板会保留。"):
    target==="objects"?tr("另建分组与锁定副本？原有画板会保留。"):
    target==="section"?tr("另建区域框副本？原有画板会保留。"):
    target==="table"?tr("另建表格副本？原有画板会保留。"):
    target==="group"?tr("另建流程组副本？原有画板会保留。"):
    target==="curve"?tr("另建曲线副本？直线路径、手写和普通画板会保留。"):
    target==="path"?tr("另建路径副本？旧版画板和手写副本将保留。"):
    target==="ink"?tr("另建手写副本？旧版画板将保留。"):tr("从旧副本另建当前副本？原来的旧副本会保留。");
}
function portableSaveBlocked(){
  return saving||reopening||importsBusy()||ink.drawing||textOverlay.active;
}
function androidSaveBlocked(){
  return saving||reopening||importsBusy()||choosingDesktopFile||textOverlay.active||storageRead==="checking";
}
function reportLocalSaveError(error:unknown,target:CopySlot){
  if(error instanceof SaveConflictError){
    saveConflict=true;
    if(!recoveryChoices.includes(target))recoveryChoices.unshift(target);
  }
  else savedHint=tr("保存失败，画板未丢失");
}
async function save(){
  if(webJoin)return;
  if(obsidian){obsidian.save();return;}
  if(portable){
    if(portableSaveBlocked())return;
    const {generation}=editor,doc=projectSnapshot(),revision=editor.history.revision;
    saving++;savedHint=undefined;updateStatus();
    try{
      const result=await portable.saveAs(currentBoardTitle(),name=>
        projectDownload(doc,vault,{title:name,fileName:name+".mgcanvas"},"editable",lifetime.signal));
      if(result&&generation===editor.generation&&!lifetime.signal.aborted){
        if(result.saved){editor.markSaved(generation,revision);sounds.cue("save");}
        savedHint=result.message+(revision===editor.history.revision?"":tr(" · 仍有新修改"));
      }
    }catch(error){savedHint=tr("另存失败 · ")+String(error);}
    finally{saving--;if(!lifetime.signal.aborted)updateStatus();}
    return;
  }
  if(desktopFiles)return saveToProjectFile();
  if(android){
    if(androidSaveBlocked())return;
    const {generation,history:{revision}}=editor;
    saving++;updateStatus();
    try{
      if(await keepAndroidBoard(true)){
        editor.markSaved(generation,revision);recovery?.flush(true);
        savedHint=tr("已保存到应用内");showCanvasNotice(savedHint);
      }
    }finally{saving--;updateStatus();}
    return;
  }
  if(bridgePage){
    if(!liveCommands)return;
    try{await liveCommands.request("save",{baseRevision:liveCommands.status().revision},lifetime.signal);savedHint=editor.dirty?tr("已保存快照，页面仍有新修改"):tr("已保存到工程文件");}
    catch(error){savedHint=error instanceof Error?error.message:tr("工程保存失败");}
    if(!lifetime.signal.aborted)updateStatus();
    return;
  }
  const request=confirmLocalSave();if(!request)return;
  const {target,seed}=request;
  saving++;savedHint=undefined;updateStatus();
  try {
    const snapshot={document:projectSnapshot(),generation:editor.generation,revision:editor.history.revision,names:projectNames};
    const complete=versionLibrary?.prepare({doc:snapshot.document,vault,names:snapshot.names,camera:boardCamera()});
    const result=await localCopies!.save(target,snapshot,vault);
    complete?.();
    if(lifetime.signal.aborted||result.generation!==editor.generation)return;
    importedVersion=undefined;
    if(seed)activeCopy=target;
    if(!recoveryChoices.includes(target))recoveryChoices.unshift(target);
    unopenedLocalBoard=false;
    editor.markSaved(result.generation,result.revision);
    sounds.cue("save");
  } catch(error){
    reportLocalSaveError(error,target);
  } finally{
    saving--;if(!lifetime.signal.aborted)updateStatus();
  }
}
function recoveredCopyNotice(){
  showCanvasNotice(tr("本地记录异常，已打开可恢复的副本。请核对内容并导出工程。"));
}
function missingLocalCopy(slot:CopySlot){
  // Never pin to an empty alternate merely because its former record
  // disappeared, or fall through to an unchosen copy on reopen.
  if(!activeCopy&&!requireChoice&&defaultCopy===slot)activeCopy=slot;
  if(activeCopy===slot){
    unopenedLocalBoard=false;
    if(slot==="fallback"){localCopies!.adoptBaseline(slot,undefined);saveConflict=false;}
  }
  savedHint=tr("此副本没有已保存的画板");
}
function reopenBlocked(){
  return reopening||desktopFiles&&saving||storageRead==="checking";
}
async function reopen(slot=activeCopy??defaultCopy){
  if(reopenBlocked()||!slot||!canReplace(tr("放弃当前未保存的修改，打开本地画板？")))return;
  const startRevision=editor.history.revision, startGeneration=editor.generation;
  const priorChoice=requireChoice;
  applyInkActions(ink.interrupt());reopening=true;savedHint=undefined;updateStatus();
  try{
    const copies=await inspectCopies();
    if(lifetime.signal.aborted)return;
    // If a retry found a new divergence while neither copy is chosen, do
    // not infer a choice from the previously generic "reopen" click.
    if(requireChoice&&!priorChoice&&!activeCopy){storageRead="ready";return;}
    const copy=await localCopies!.readCopy(slot,copies[slot]);
    if(lifetime.signal.aborted)return;
    const stored=copy?.project;
    storageRead=copy?.recovered?"failed":"ready";
    // A successful retry may find a backup that startup couldn't read.
    // If it cannot be adopted without discarding new edits, protect it.
    if(editor.history.revision!==startRevision || editor.generation!==startGeneration){
      if(!activeCopy&&!requireChoice&&!saveConflict){
        activeCopy=slot;
        if(isSaveSlot(slot)&&copy&&!copy.recovered)localCopies!.adoptBaseline(slot,copy.bytes);
      }
      if(activeCopy===slot)unopenedLocalBoard=Boolean(stored);
      savedHint=tr("已有新修改，未切换画板");return;
    }
    if(!stored){missingLocalCopy(slot);return;}
    if(android&&!await keepAndroidBoard())return;
    adopt(stored,true);
    activeCopy=slot;
    if(copy?.recovered)recoveredCopyNotice();
    else if(isSaveSlot(slot)&&copy){localCopies!.adoptBaseline(slot,copy.bytes);saveConflict=false;}
    unopenedLocalBoard=false;
  }catch{
    storageRead="failed";
  }finally{
    reopening=false;if(!lifetime.signal.aborted)updateStatus();
  }
}
ui.on("save","click",()=>void save());
ui.on("open","click",()=>mac?void openLegacyDesktop():void reopen());
for(const [index,button] of alternateCopyButtons.entries())ui.on(button,"click",()=>{
  const slot=alternateCopies(activeCopy??defaultCopy)[index];
  if(slot)void reopen(slot);
});
function restoreCalendarDraft(draft:TextDraft,t:Extract<DraftTarget,{kind:"calendar"}>){
  const item=objectById(editor.doc,t.id);
  if(item?.kind==="calendar"&&item.month===t.day.slice(0,7)&&(item.entries[t.day]??"")===t.before&&
    // Older drafts could start from a generated label that was never in the project.
    (t.beforeHoliday===undefined||item.holidays?.[t.day]===undefined||item.holidays[t.day]===t.beforeHoliday)&&
    !editor.isLocked(t.id)&&!editor.isHidden(t.id)){
    editor.select(t.id);
    dayEditor.open(item,t.day,"write",draft);
  }
}
function restorePlainDraft(draft:TextDraft,t:Extract<DraftTarget,{kind:"text"}>){
  const item=objectById(editor.doc,t.id);
  if(item?.kind==="text")startText(item,Boolean(t.at&&!item.text));
  else if(!item&&t.at)startText({...createText(t.at),id:t.id});
  if(textFormatDraft&&draft.style){
    const s=draft.style;
    const styled=planTextStyle(textFormatDraft,{width:textFormatDraft.width,fontSize:s.fontSize,align:s.align,color:s.color,
      colorMode:s.colorMode,background:s.background??"transparent",fontFamily:s.fontFamily??"system",fontWeight:s.fontWeight??500,italic:s.italic??false});
    if(styled){textFormatDraft=styled;textOverlay.restyle(styled);}
  }
}
function restoreTextDraft(draft:TextDraft){
  const t=draft.target;
  if(t.kind==="calendar")return restoreCalendarDraft(draft,t);
  if(t.kind==="text"){
    restorePlainDraft(draft,t);
  }else if(t.kind==="card"){
    const existing=objectById(editor.doc,t.id);
    if(!existing||isCard(existing)){
      const base=existing??{...newCard(t.content.kind,t.at,"",t.fill),id:t.id};
      const paper=base.fill===t.fill?base:withCardPaper(base,t.fill);
      startCard({...paper,content:t.content});
    }
  }else if(t.kind==="cell"){
    if(objectById(editor.doc,t.id)?.kind==="table"){editor.select(t.id);tables.startEdit({row:t.row,col:t.col},t.style);}
  }else if(t.kind==="label"){
    const item=objectById(editor.doc,t.id);if(item?.kind==="shape")startFlowLabel(item,undefined,draft);
    return;
  }else if(t.kind==="map"){
    if(!objectById(editor.doc,t.mapId)){
      const next=newMindDraft(editor,t.at,t.mapId,t.id);
      startTopic({...next,map:{...next.map,...editor.creationStyles.mindmap,layout:t.layout??next.map.layout}});
    }
  }else{
    const ref={mapId:t.mapId,topicId:t.kind==="topic"?t.id:t.relativeTo};
    const plan=t.kind==="topic"?topicDraft(editor,ref):topicDraft(editor,ref,t.kind==="sibling"&&t.before?"sibling-before":t.kind,t.id,t.kind==="child"?t.side:undefined);
    if(plan&&mind.focus(ref.mapId,ref.topicId,true))startTopic(plan);
  }
  textOverlay.restoreDraft(draft);
}
// Recovery continuously protects the active board. Before replacing it, commit a
// separate, reopenable copy in app storage without involving the system picker.
let androidBoardId=android?allocateId("board"):undefined;
let library:Awaited<ReturnType<typeof androidLibrary>>|undefined;
let keepingBoard=false;
function bindAndroidDocument(origin:AndroidOrigin,access?:DocumentAccess,source?:Blob){
  original?.dispose();
  // A workspace restored after process death has a grant and a digest, but
  // not the original ZIP. Never let a separate export become its parent.
  let parent=source;
  let prior:string|undefined,rescueId:string|undefined;
  const session=new AndroidDocument(origin,{
    probe:probeAndroidDocument,
    changed:androidDocumentChanged,
    async write(target,signal){
      const frame={doc:projectSnapshot(),vault,camera:boardCamera(),names:projectNames,draft:localDraft()};
      const {generation,history:{revision}}=editor;
      const pinned=vault.captureSnapshot(frame.doc);
      // An interrupted provider write must never be the only copy of an edit.
      let mirror:{id:string;token:string}|undefined;
      if(recovery?.state!=="saved"||recovery.onReserve){
        if(!library)return "failed";
        // The primary can still point to an older board while running on
        // reserve. Keep this copy visible and independent of either slot.
        rescueId??=allocateId("board");
        await library.save({id:rescueId,title:currentBoardTitle()+tr("（恢复副本）"),time:Date.now()},frame);
        void listAndroidBoards().catch(()=>{});
      }else if(library&&androidBoardId){
        // Keep the proposed contents independently of both the provider and
        // active-workspace database. Never bind a rescue copy to a URI.
        mirror={id:androidBoardId,token:allocateId("mirror")};
        const time=await library.save({id:mirror.id,title:currentBoardTitle(),time:Date.now(),mirror:mirror.token},frame);
        if(original===session)showAndroidHistory(mirror.id,time);
      }
      signal.throwIfAborted();
      if(!parent){
        const prior=await readAndroidDocument("reopen",signal,target.key);
        if(prior?.unconfirmed)return "backup";
        if(!prior?.access)return "unavailable";
        try{
          if(prior.access.key!==target.key||prior.access.hash!==target.hash)return "conflict";
          parent=prior.file;
        }finally{if(prior.access.token)await releaseAndroidDocument(prior.access.token);}
      }
      const blob=await projectDownload(frame.doc,frame.vault,projectMetadata(frame.names),"archive",signal,pinned,parent);
      if(blob.size>MAX_PROJECT_CHARS)return "failed";
      const result=await saveAndroidFile(blob,frame.names.fileName??"Board.mgcanvas",signal,{origin:target});
      if(mirror&&validDigest(result))await library?.confirm(mirror.id,mirror.token,result).catch(()=>{});
      if(original===session&&generation===editor.generation&&validDigest(result)){
        parent=blob;rememberArchive(blob);editor.markSaved(generation,revision);
        void versionLibrary?.save({key:androidVersionKey(target.key),title:frame.names.title??frame.names.fileName??frame.doc.id},blob).catch(versionFailure);
      }
      return result??"failed";
    },
    notify(checkpoint){
      if(original!==session||lifetime.signal.aborted)return;
      if(checkpoint){recovery?.changed();recovery?.flush(true);}
      if(session.blocked&&prior!==session.state)showCanvasNotice(androidDocumentStatus(session.state,session.persisted));
      prior=session.state;
      updateStatus();
    },
  },access);
  original=session;
  if(!access)void session.check();
  else if(session.blocked)showCanvasNotice(androidDocumentStatus(session.state,session.persisted));
}
function androidOpenBusy(){
  return choosingDesktopFile||keepingBoard||storageRead==="checking"||ui.shareButton.read().active||
    canvasBlockers().some(reason=>reason!=="PATH_TOOL");
}
function authorizeAndroidFile(current:AndroidDocument,file:File,access:DocumentAccess){
if(file.name!==projectNames.fileName||current.origin.hash!==access.hash){
  showCanvasNotice(tr("所选文件与打开时不一致，未写入。请另存副本。"));return "deny";
}
if(!access.writable){showCanvasNotice(tr("原文件只读 · 仅在应用内编辑"));return "deny";}
if(access.key!==current.origin.key&&!window.confirm(tr("文件名和内容相同，但系统文件标识不同。确认将当前及后续修改写入刚选中的文件？")))return "cancel";
  return "accept";
}
function reuseAndroidFile(current:AndroidDocument,access:DocumentAccess,kind:AndroidOpen){
  return current.origin.key===access.key&&(kind==="next"||kind==="pick"&&
    (current.origin.dirty||current.origin.hash===access.hash));
}
function androidDocumentBlocked(kind:AndroidOpen){
  if(!android||lifetime.signal.aborted)return true;
  if(androidOpenBusy()){
    if(kind!=="next")clipboardStatus(tr("请先结束当前编辑或文件操作。"),true);
    return true;
  }
  return false;
}
async function openAndroidDocument(kind:AndroidOpen,stale?:()=>boolean){
  if(androidDocumentBlocked(kind))return false;
  const current=original,{generation,history:{revision}}=editor;
  const changed=()=>stale?.()||generation!==editor.generation||revision!==editor.history.revision||current!==original||
    textOverlay.active||dayEditor.active||ui.shareButton.read().active;
  choosingDesktopFile=true;
  if(kind!=="next")updateStatus();
  let received=false;
  let data:Awaited<ReturnType<typeof readAndroidDocument>>;
  async function openBackup(key:string,previous:boolean){
    if(kind!=="backup"&&!window.confirm(previous?
      tr("无法打开原文件。将上次写入前的备份作为应用内副本打开？原文件会保持不变。"):
      tr("上次写回未确认。将写入前的备份作为应用内副本打开？原文件会保持不变。")))return;
    if(data?.access?.token)await releaseAndroidDocument(data.access.token);
    data=await readAndroidDocument("backup",lifetime.signal,key);
    if(!data?.access||lifetime.signal.aborted)return;
    if(changed()){showCanvasNotice(tr("已有新修改，未切换画板"));return;}
    const {file,access}=data;
    const result=await importProject(file.name,()=>file);
    if(!result.ok){showCanvasNotice(result.message);return;}
    if(await keepAndroidBoard(true)){
      if(!access.previous)await recoveredAndroidBackup(key,access.hash);
      showCanvasNotice(tr("已将写入前的备份保存到应用内。"));
    }
  }
  function recoverUnconfirmed(key:string,previous:boolean){
    if(!previous&&current&&current.origin.key===key)return current.check(true);
    if(kind==="authorize"){
      showCanvasNotice(tr("所选文件与打开时不一致，未写入。请另存副本。"));return;
    }
    return openBackup(key,previous);
  }
  async function importLinkedFile(file:File,access:Parameters<typeof acceptAndroidDocument>[0]){
    const link=!access.shared;
    const result=await importProject(file.name,()=>file,undefined,link?access:undefined);
    if(!result.ok){
      showCanvasNotice(result.message);
      if(link&&access.previous&&result.code==="INVALID"&&!changed())await openBackup(access.key,true);
      return;
    }
    if(link&&kind!=="reopen"&&original?.origin.key===access.key){
      const opened=original;
      try{opened.persisted=(await acceptAndroidDocument(access)).persisted;}
      catch{await opened.check(true);}
    }
  }
  try{
    if(kind==="backup"){
      if(current)await openBackup(current.origin.key,current.previous);
      return received;
    }
    if(kind!=="next")await current?.flush();
    data=await readAndroidDocument(kind,lifetime.signal,current?.origin.key,()=>{received=true;});
    if(!data||lifetime.signal.aborted)return false;
    if(changed()){showCanvasNotice(tr("已有新修改，未切换画板"));return received;}
    if(data.unconfirmed){
      const restore=recoverUnconfirmed(data.unconfirmed,!!data.previous);
      if(restore)await restore;
      return received;
    }
    const {file,access}=data;
    if(!file||!access)return received;
    if(kind==="authorize"&&current){
      const permission=authorizeAndroidFile(current,file,access);
      if(permission!=="accept")return permission==="cancel"?received:false;
      const accepted=await acceptAndroidDocument(access);
      if(changed()){showCanvasNotice(tr("已有新修改，未切换画板"));return received;}
      bindAndroidDocument({...current.origin,key:access.key},accepted,file);
      recovery?.changed();recovery?.flush(true);
      await original?.flush();
    }else if(current&&reuseAndroidFile(current,access,kind)){
      // Preserve undo, camera and unsent edits. A different digest is not a new grant.
      if(current.origin.hash===access.hash)await acceptAndroidDocument(access);
      await current.check(true);
      await current.flush();
    }else{
      await importLinkedFile(file,access);
    }
    return received;
  }catch(error){
    if(!lifetime.signal.aborted)showCanvasNotice(error instanceof Error?error.message:tr("无法读取原文件，请检查授权或重新选择文件。"));
    return received;
  }finally{
    if(data?.access?.token)await releaseAndroidDocument(data.access.token);
    choosingDesktopFile=false;
    if(!lifetime.signal.aborted)updateStatus();
  }
}
function watchAndroidDocuments(){
  const {signal}=lifetime;
  if(signal.aborted)return;
  let queued=false,draining=false;
  let stale:(()=>boolean)|undefined;
  let retry:ReturnType<typeof setTimeout>;
  async function drain(){
    if(draining||signal.aborted)return;
    // Remember edits made while waiting for a dialog, or while rejecting a prior
    // intent in this batch. Do not switch behind the user's next edit.
    const {generation,history:{revision}}=editor;
    stale??=()=>generation!==editor.generation||revision!==editor.history.revision;
    if(document.hidden)return;
    clearTimeout(retry);
    if(androidOpenBusy()||root.querySelector("dialog[open]")){
      retry=setTimeout(drain,800);return;
    }
    draining=true;queued=false;
    const more=await openAndroidDocument("next",stale);
    draining=false;
    if(!more&&!queued||generation!==editor.generation)stale=undefined;
    if(more||queued)void drain();
  }
  function check(){
    if(!document.hidden&&!choosingDesktopFile&&!reopening)void original?.check();
  }
  window.addEventListener("mgcanvas-document",()=>{
    queued=true;
    if(ui.androidMenuPage.read()==="menu")root.querySelector<HTMLDialogElement>("#phone-menu[open]")?.close();
    desktopFileCenter?.close();void drain();
  },{signal});
  listen(document,"visibilitychange",()=>{if(!document.hidden){check();void drain();}});
  listen(window,"focus",check);
  const poll=setInterval(()=>{
    if(!document.hidden&&!choosingDesktopFile&&!reopening)void original?.poll();
  },30000);
  cleanups.push(()=>{clearInterval(poll);clearTimeout(retry);});
  void drain();
}
function showAndroidHistory(id?:string,time?:number){
  if(lifetime.signal.aborted||id!==androidBoardId)return;
  ui.patch("android-history",{value:time?id:undefined,title:time?String(time):undefined});
}
async function listAndroidBoards(){
  if(!library)return;
  const boards=await library.list();
  showAndroidHistory(androidBoardId,boards.find(item=>item.id===androidBoardId)?.checkpoint);
  if(!lifetime.signal.aborted)ui.androidBoards.set(boards.filter(item=>item.id!==androidBoardId));
}
async function keepAndroidBoard(force=false,detach=false){
  if(!android)return true;
  if(keepingBoard||storageRead==="checking"||!androidBoardId)return false;
  const {doc,generation}=editor,draft=localDraft();
  if(!force&&!doc.order.length&&!editor.history.revision&&!projectNames.title&&!projectNames.fileName&&!draft)return true;
  keepingBoard=true;
  try{
    await original?.flush();
    if(lifetime.signal.aborted||generation!==editor.generation||doc!==editor.doc)return false;
    if(!library)library=await androidLibrary(window.indexedDB,versionLibrary);
    const time=await library.save({id:androidBoardId,title:currentBoardTitle(),time:Date.now()},
      {doc:projectSnapshot(),vault,camera:boardCamera(),names:projectNames,draft,androidOrigin:detach?undefined:original?.origin});
    if(lifetime.signal.aborted||generation!==editor.generation||doc!==editor.doc)return false;
    showAndroidHistory(androidBoardId,time);
    return true;
  }catch{
    savedHint=tr("应用内保存失败，请检查可用空间或导出工程。");showCanvasNotice(savedHint);return false;
  }finally{keepingBoard=false;}
}
bindAndroidDocuments();
function bindAndroidDocuments(){
  if(android){
    for(const kind of ["pick","authorize","reopen","backup"] as const)
      ui.on("android-"+kind,"click",()=>void openAndroidDocument(kind));
    ui.on("android-retry","click",async()=>{
      const current=original;
      await current?.check(true);
      await current?.flush();
    });
    ui.on("android-history","click",async()=>{
      const {value:id,title:time}=ui.control("android-history").read();
      if(!library||!id||id!==androidBoardId||!time||keepingBoard||saving||reopening||choosingDesktopFile)return;
      keepingBoard=true;updateStatus();
      try{
        const title=currentBoardTitle()+tr("（恢复副本）");
        await library.restore(id,Number(time),{id:allocateId("board"),title,time:Date.now()});
        await listAndroidBoards();
        if(!lifetime.signal.aborted)showCanvasNotice(tr("已将历史快照另存到「最近画板」。"));
      }catch{
        if(!lifetime.signal.aborted)showCanvasNotice(tr("无法另存历史快照，请检查可用空间。"));
      }finally{keepingBoard=false;updateStatus();}
    });
    ui.on("android-board","click",async event=>{
      const button=event.target instanceof Element&&event.target.closest<HTMLElement>("[data-android-board]");
      const id=button&&button.dataset.androidBoard;
      if(!button||!library||!id||id===androidBoardId||reopening||saving||keepingBoard||choosingDesktopFile||importsBusy())return;
      if(button.dataset.remove){
        if(!window.confirm(tr("从应用内删除这张画板？")))return;
        try{await library.remove(id);await listAndroidBoards();}catch{showCanvasNotice(tr("无法删除画板。"));}
        return;
      }
      button.closest("dialog")?.close();
      reopening=true;updateStatus();
      try{
        const board=await library.read(id);
        if(!await keepAndroidBoard()||lifetime.signal.aborted)return;
        adopt(board.project,!board.recovered,board.head.names,board.head.draft);
        editor.setCamera(board.head.camera);
        if(board.recovered)recoveredCopyNotice();
        else{
          androidBoardId=id;
          if(board.head.androidOrigin)bindAndroidDocument(board.head.androidOrigin);
        }
        recovery?.changed();recovery?.flush(true);savedHint=undefined;
      }catch{
        const rescue=await latestAppVersion("android/"+id);
        if(rescue&&!lifetime.signal.aborted&&await keepAndroidBoard()){
          adopt(rescue.project,false);archiveBase=rescue.bytes;
          recovery?.changed();recovery?.flush(true);recoveredCopyNotice();
        }else showCanvasNotice(tr("无法打开应用内画板。"));
      }
      finally{reopening=false;updateStatus();}
    });
    cleanups.push(()=>library?.close());
  }
}
async function latestAppVersion(key:string){
  if(!versionLibrary||!versionsEnabled()||!key||ui.shareButton.read().active)return;
  for(const item of await versionLibrary.list(key).catch(()=>[])){
    if(lifetime.signal.aborted)return;
    try{
      const bytes=await versionLibrary.read(item.id);
      return {bytes,project:await readProjectForOpen(bytes,lifetime.signal)};
    }catch{/* A damaged application version must not hide earlier successes. */}
  }
}
async function startDesktopWorkspace(){
  storageRead="ready";readDesktopCloseMode();textOverlay.onDraftChange=desktopEdited;
  // The first non-prefetch poll also advertises a parked window as ready.
  await startupPlacement;
  if(lifetime.signal.aborted)return;
  if(!privateStart&&!practice&&!newNativeWindow&&closeMode==="local"){
    const generation=editor.generation;
    const untouched=()=>!lifetime.signal.aborted&&!desktopFileId&&!desktopChanged&&!reopening&&!closingDesktop&&
      editor.generation===generation&&!editor.history.revision&&!editor.doc.order.length&&!textOverlay.active&&!canvasBlockers().length;
    if((await startupPreferences?.catch(()=>undefined))?.blankStart&&untouched()){
      const notes=await listDesktopDrafts().catch(()=>[]);
      const latest=notes.find(note=>note.id.startsWith("draft-note-"));
      if(latest&&untouched())await restoreDesktopDraft(latest.id,untouched);
    }
  }
  if(privateStart&&!await protectCurrentBoard("create")&&!lifetime.signal.aborted)await closeDesktopProject();
}
function startWorkspaceRecovery(entry:string){
  const prepared=prepareBrowserRecovery(window,entry,()=>({
    doc:projectSnapshot(),vault,camera:boardCamera(),draft:localDraft(),names:projectNames,androidBoardId,androidOrigin:original?.origin,
    lineage:importedVersion??copyVersion(activeCopy),
  }),updateStatus,()=>ink.drawing||editor.draggingObjects||editor.transforming||Boolean(paths.pointer||flow.pointer||mind.pointer),writeCheckpoint,versionLibrary);
  recovery=prepared.recovery;
  textOverlay.onDraftChange=()=>recovery?.changed();
  return prepared.ready.catch(()=>undefined);
}
function restoreStoredWorkspace(stored:WorkspaceData,savedId:string|false|undefined,separate:boolean,canRestore:boolean){
  if(!canRestore){recovery!.conflict("startup-edited");return;}
  adopt(stored.project,true,stored.head.names,stored.head.draft);
  if(savedId&&!separate)androidBoardId=savedId;
  const origin=stored.head.androidOrigin;
  // Do not retry an older unsent edit automatically when two versions exist.
  if(android&&origin&&!(separate&&origin.dirty))bindAndroidDocument(origin);
  importedVersion=stored.head.lineage??stored.project.document.schemaVersion;
  recovery!.activate(!separate,Boolean(separate),android);
  if(recovery!.rescued)recoveredCopyNotice();
  else if(separate){
    showCanvasNotice(tr("恢复记录不一致，请在「最近画板」检查保留的副本。"));
  }
}
function startupState(generation:symbol,manual:ProjectPackage|undefined,manualFailed:boolean){
  const edited=editor.generation!==generation||editor.history.revision!==0||Boolean(localDraft());
  const canRestore=!edited&&!textOverlay.active&&!dayEditor.active&&(!editor.busy||editor.navigating)&&!reopening&&!paths.mode&&!ink.drawing&&!importsBusy();
  storageRead=manualFailed?"failed":"ready";
  unopenedLocalBoard=Boolean(manual);
  return {edited,canRestore};
}
function restoreInitialBoard(rescue:Awaited<ReturnType<typeof latestAppVersion>>,manual:ProjectPackage|undefined,manualFailed:boolean,canRestore:boolean,edited:boolean){
  if(rescue&&canRestore){
    adopt(rescue.project,false);archiveBase=rescue.bytes;
    recoveredCopyNotice();
  }else if(manual&&!embeddedProject&&!newNativeWindow&&canRestore){
    adopt(manual,true);unopenedLocalBoard=false;
    if(manualFailed)recoveredCopyNotice();
  }
  // Manual copies have their own keys and explicit overwrite checks. New edits can be
  // recovered even while the user decides between old copies or retries a manual read.
  recovery?.activate(false,edited,android);
}
function canRecoverAppVersion(stored:WorkspaceData|undefined){
  return !stored&&recovery?.state==="unavailable"&&versionLibrary&&versionsEnabled();
}
function startBrowserWorkspace(){
  if(portable||webJoin){storageRead="ready";return Promise.resolve();}
  return desktopFiles?startDesktopWorkspace():startLocalWorkspace();
}
async function startLocalWorkspace(){
  const generation=editor.generation;
  const path=window.location?.pathname;
  const entry=embeddedProject||newNativeWindow?path+"#"+editor.doc.id:path;
  const readyRecovery=path?startWorkspaceRecovery(entry):undefined;
  const [copies,stored,boards]=await Promise.all([inspectCopies(true).catch(()=>undefined),readyRecovery,
    android?androidLibrary(window.indexedDB,versionLibrary).catch(()=>undefined):undefined]);
  if(lifetime.signal.aborted){boards?.close();return;}
  library=boards;
  const savedId=android&&stored?.head.androidBoardId;
  const separate=savedId&&stored&&(!boards||await boards.separate(savedId,stored).catch(()=>true));
  if(lifetime.signal.aborted)return;
  if(android&&!stored)void listAndroidBoards().catch(()=>{});
  let manual:ProjectPackage|undefined,manualFailed=!copies;
  if(copies&&defaultCopy&&!requireChoice){
    try{
      const copy=await localCopies!.readCopy(defaultCopy,copies[defaultCopy]);
      if(lifetime.signal.aborted)return;
      if(copy){
        manual=copy.project;
        if(copy.recovered)manualFailed=true;
        else if(isSaveSlot(defaultCopy))localCopies!.adoptBaseline(defaultCopy,copy.bytes);
      }
      activeCopy=defaultCopy;
    }catch{manualFailed=true;}
  }
  if(lifetime.signal.aborted)return;
  let rescue:Awaited<ReturnType<typeof latestAppVersion>>;
  if(canRecoverAppVersion(stored)){
    try{rescue=await latestAppVersion(window.localStorage.getItem(workspaceVersionKey(entry))??"");}catch{}
    if(lifetime.signal.aborted)return;
  }
  const {edited,canRestore}=startupState(generation,manual,manualFailed);
  if(stored)return restoreStoredWorkspace(stored,savedId,Boolean(separate),canRestore);
  restoreInitialBoard(rescue,manual,manualFailed,canRestore,edited);
}

function canReplace(message:string):boolean {
  return (!(editor.dirty&&editor.history.revision>0)&&!textOverlay.active&&!dayEditor.recoverable&&!elementNoteDirty())||window.confirm(message);
}
function adopt(project:ProjectPackage,saved:boolean,names:ProjectNames=project,draft?:TextDraft,fileId?:string,draftId?:string,
    install?:(saved:boolean)=>void,refreshAssets?:AssetVault,localView?:ProjectNames["view"],viewMode=desktopFiles?preference("boardView"):"file"){
  if(lifetime.signal.aborted)return;
  const staged=refreshAssets??(install?AssetVault.takeProjectAssets(project.assets):new AssetVault(project.assets));
  original?.dispose();original=undefined;
  selectionClipboard.dispose();
  if(hasContact())interruptCanvas(true);
  chooseFirstPath=false;practice=undefined;centerPracticeOnOpen=false;practiceCamera=undefined;ui.onboarding.set(undefined);
  const selection=refreshAssets&&editor.doc.id===project.document.id?editor.selectedIds:undefined;
  pictureImports.cancel();largeImports.cancel();pictureBackpressure=false;
  activeNote()?.finish("cancel",false);
  elementNoteBubbles.clearSelection();
  dismissArrange();
  timelineDialog.close();ganttDialog.close();chartEditor.cancel();ui.chartTask.set(undefined);
  root.querySelector<HTMLDialogElement>(".project-viewer[open]")?.close();
  stickers.dismiss();
  applyInkActions(ink.interrupt(true));setInkMode(false);laser.clear();
  taskLinks.reset();dayEditor.reset();textOverlay.close();armText(false);setFlowMode();exitMind();animations.retain();animationDamage=undefined;imageCache.reset();
  filesOnCanvas.clear();
  externalFiles.reset();
  importedVersion=saved?undefined:project.document.schemaVersion;
  projectEncoding=project.encoding??"legacy";
  if(!refreshAssets){
    setDesktopFileId(fileId);
    desktopAutoNamed=false;desktopAutomaticName=undefined;desktopRenameHint=undefined;
  }else pins?.bind(desktopFileId,desktopEncrypted,true);
  resetDesktopDiskState();
  archiveBase=undefined;lastArchiveExport=undefined;checkpointed=undefined;desktopNamingId=undefined;desktopConfirmedNode=undefined;desktopLabelDraft=undefined;
  vault=staged;
  if(names.largeAssets||project.largeAssets)vault.allowLargeAssets();
  largeImports=largeImportsForBoard();
  if(android){
    androidBoardId=allocateId("board");
    void listAndroidBoards().catch(()=>{});
  }
  if(install)install(saved);else editor.open(project.document,saved);
  if(hasReferences(editor.doc)){
    const generation=editor.generation;
    void externalFiles.check(true).then(()=>{
      if(generation!==editor.generation||lifetime.signal.aborted)return;
      const missing=attachments(editor.doc).filter(o=>o.reference&&externalFiles.issue(o));
      if(!missing.length)return;
      clipboardStatus(tr("画板已打开。右键引用的附件，选择「重新定位」或「选择附件文件夹」。"),true);
    }).catch(()=>{});
  }
  rescueMarkers?.dispose();
  rescueMarkers=project.rescueIssues?.length?markRescuedBoard(viewport,project.rescueIssues,locateRescuedObject):undefined;
  projectNames=readProjectNames({...names,largeAssets:vault.largeAssets,view:project.view??names.view});updateProjectHeading();
  if(desktopFiles){
    desktopSavedCount=fileId?project.document.order.length:0;desktopPublished=undefined;
    if(!refreshAssets){desktopDraftId=draftId??allocateId(fileId?"draft":"draft-note");desktopImported=!saved;}
    desktopChanged=false;desktopSaveError=undefined;desktopAutosave?.reset();
    if(!saved||draft)desktopEdited();
  }
  if(draft)restoreTextDraft(draft);
  openingView=selection?currentView():undefined;
  if(selection)editor.selectObjects(selection);
  else if(draft)fit();
  else fitOrRestore(restoredView(viewMode,projectNames.view,localView));
}
const imagePicker=required<HTMLInputElement>("image-picker");
const tierImagePicker=required<HTMLInputElement>("tier-image-picker");
let tierPictureTarget:TierCard|undefined;
listen(tierImagePicker,"cancel",()=>{tierPictureTarget=undefined;});
ui.on("tier-image-picker","change",()=>{
  const card=tierPictureTarget,files=Array.from(tierImagePicker.files??[]);
  tierImagePicker.value="";tierPictureTarget=undefined;
  if(card&&tierEditable(card)&&files.length)void addTierImages(card,files);
});
async function addTierImages(card:TierCard,files:readonly TierImage[],to?:TierSlot){
  const generation=editor.generation,list=card.content.ranking;
  const issue=tierImageIssue(files,tierRows(list).reduce((n,row)=>n+row.length,0));
  if(issue){showCanvasNotice(issue);return;}
  try{
    const resources=await readTierImages(files);
    if(lifetime.signal.aborted||generation!==editor.generation||reopening||closingDesktop)return;
    const target=to??{row:list.tiers.length,index:list.pool.length};
    const ranking=changeTierItems(list,target,resources.map(file=>({image:file.path,text:""})));
    const next=withRanking(card,ranking);
    const current=()=>!lifetime.signal.aborted&&generation===editor.generation&&!reopening&&!closingDesktop&&tierEditable(card);
    const committed=await largeImports.run(current,()=>commitTierList(editor,vault,card,next,resources,tr("添加排行图片")));
    if(committed===undefined||generation!==editor.generation)return;
    if(!committed){
      showCanvasNotice(tr("画板未更新，请检查输入、锁定或隐藏状态"));return;
    }
    revealTierItem(next,target);
    canvas.focus({preventScroll:true});
  }catch(error){
    if(!lifetime.signal.aborted&&generation===editor.generation)clipboardFailure(tr("无法添加排行图片"),error,true);
  }
}
const projectPicker=required<HTMLInputElement>("project-picker");
const markdownPicker=required<HTMLInputElement>("markdown-picker");
const mindFilePicker=required<HTMLInputElement>("mind-file-picker");
const pictureFile=(file:File)=>!previewFormat(file.name)&&(IMAGE_MIMES.some(mime=>mime===file.type)||/\.(png|jpe?g|webp|avifs?|gif|bmp|svg)$/i.test(file.name));
ui.on("import-markdown","click",()=>{
  if(mac)void chooseDesktopProject("markdown");
  else markdownPicker.click();
});
function markdownOrigin(){return screenToWorld({x:Math.max(unobstructedLeft()+20,unobstructedCenter()-235*editor.camera.zoom),y:Math.max(20,height/2-130*editor.camera.zoom)},editor.camera);}
ui.on("markdown-picker","change",()=>{
  const file=markdownPicker.files?.[0];markdownPicker.value="";
  if(file)void importMarkdown(suppliedFiles([file]),markdownOrigin());
});
async function insertDocumentFiles(files:File[],offset?:number){
  if(webJoin)return;
  const field=textOverlay.card;
  if(!field||field.composing||field.item.content.kind!=="markdown")return;
  const {item,editingSource}=field,generation=editor.generation;
  const {start,end}=offset===undefined?field.selection():{start:offset,end:offset};
  importing++;updateStatus();
  try{
    const {items,source}=await fileInsertion(files,new Set(item.content.media?.map(m=>m.path)));
    if(generation!==editor.generation||field!==textOverlay.card||field.item!==item||field.composing||reopening){
      clipboardStatus(tr("文档已更改，请重新插入附件。"),true);return;
    }
    const prefix=item.label.slice(0,start),suffix=item.label.slice(end);
    const inserted=(prefix&&!prefix.endsWith("\n")?"\n":"")+source+"\n";
    const label=prefix+inserted+suffix;
    if(label.length>MAX_CARD_TEXT)throw new Error(tr("内容超过文档框可容纳的大小"));
    const current=()=>generation===editor.generation&&field===textOverlay.card&&field.item===item&&!field.composing&&!reopening&&!closingDesktop;
    if(await largeImports.run(current,()=>commitResources(editor,vault,{...item,label},items,generation))&&generation===editor.generation){
      textOverlay.close();
      const saved=editor.doc.objects[item.id],at=prefix.length+inserted.length;
      if(isCard(saved)){startCard(saved);textOverlay.card?.restore(label,at,at,editingSource);}
      recovery?.flush();
    }
  }catch(error){clipboardFailure(tr("无法插入附件"),error,true);}
  finally{importing--;updateStatus();}
}
async function importMarkdown(entries:DroppedEntry[],at:Point,read?:ReadMarkdownFiles){
  if(lite()){proHint();return;}
  const generation=editor.generation;
  const current=()=>generation===editor.generation&&!lifetime.signal.aborted&&!reopening&&!closingDesktop&&!textOverlay.active&&!ink.drawing;
  if(!current())return;
  importing++;updateStatus();
  try{
    const batch=await readMarkdownDrop(entries,current,read,linkIncoming);
    if(!batch||!current())return;
    const {documents,linked,loose,missing,name}=batch;
    const extras=await readCanvasFiles(loose,lifetime.signal,current);
    if(!extras||!current())return;
    if(lite()){proHint();return;}
    activateSelectionTool();
    if(await largeImports.run(current,()=>commitCanvasFiles(editor,vault,[...documents,...extras],at,generation,"fit"))&&current()){
      savedHint=tr("已导入 ")+(documents.length===1?name:documents.length+tr(" 份 Markdown 文档"))+
        (linked?" · "+linked+tr(" 个关联文件"):"")+
        (missing?" · "+missing+tr(" 个引用未找到，可将文档与附件一起拖入或粘贴"):"");
      canvas.focus({preventScroll:true});
      recovery?.flush();
    }
  }catch(error){if(current())clipboardFailure(tr("无法读取 Markdown 文件"),error,true);}
  finally{importing--;updateStatus();}
}
function canUseMindMapFile(){
  return !closingDesktop&&!choosingDesktopFile&&!saving&&!lockControlsBusy()&&!outlineDialog.open&&
    !textOverlay.active&&!flow.working&&!(paths.mode==="draw"&&paths.points.length);
}
ui.on("mind-import-file","click",()=>{
  if(importsBusy()||!canUseMindMapFile())return;
  if(windows)void importMindMapFile(openDesktopMindMap);
  else mindFilePicker.click();
});
ui.on("mind-file-picker","change",()=>{
  const file=mindFilePicker.files?.[0];mindFilePicker.value="";
  if(file)void importMindMapFile(()=>file);
});
async function importMindMapFile(read:()=>File|undefined|Promise<File|undefined>){
  if(importsBusy()||!canUseMindMapFile())return;
  const generation=editor.generation;
  const layout=mind.armed?creationLayout:undefined;
  const origin=screenToWorld({x:unobstructedCenter(),y:height/2},editor.camera);
  const isCurrent=()=>!lifetime.signal.aborted&&generation===editor.generation;
  importing++;savedHint=undefined;updateStatus();
  try{
    const file=await read();
    if(!file||!isCurrent())return;
    const {readMindMapOutline}=await import("../platform/mindmap-import.ts");
    const {rows,rootTitle}=await readMindMapOutline(file);
    if(!isCurrent()||!canUseMindMapFile())return;
    const imported=importTopicRows(editor,rows,origin,{rootTitle,layout});
    if(!imported)throw new Error(tr("当前画板无法添加脑图。"));
    paths.cancel();enterMind(imported);
    updateScene();
    const group=projector.group(imported.mapId,scenePatch);
    if(group)editor.setCamera(fitCanvas([group],canvasViewport(true)));
    savedHint=tr("已导入脑图 · ")+file.name;
  }catch(error){if(isCurrent())savedHint=tr("导入脑图失败 · ")+(error instanceof Error?error.message:String(error));}
  finally{importing--;updateStatus();}
}
type PicturePlacement={kind:"standalone";at:Point;size?:ImagePlacementSize}|{kind:"new-node";at:Point}|PictureTarget;
type PictureSource=File|Sticker|Uint8Array;
let picturePickerTarget:{generation:symbol;placement:PicturePlacement;current?:()=>boolean}|undefined;
function pictureNode(id:Id){
  return editablePictureTarget(editor,{kind:"node",id});
}
function pictureBlocked(target:PictureTarget){
  if(editablePictureTarget(editor,target))return false;
  clipboardStatus(editor.isLocked(target.id)?tr("节点已锁定，无法设置图片。"):tr("当前节点不可编辑，无法设置图片。"),true);
  return true;
}
function openPicturePicker(placement?:PicturePlacement){
  if(webJoin)return;
  if(lockControlsBusy()||textOverlay.active||placement&&"id" in placement&&pictureBlocked(placement))return;
  picturePickerTarget=placement&&{generation:editor.generation,placement,
    current:"id" in placement?watchPictureTarget(editor,placement,()=>mind.selected):undefined};
  imagePicker.click();
}
function removeNodePicture(id:Id){
  if(lockControlsBusy()||textOverlay.active||!pictureNode(id))return;
  if(clearFlowImage(editor,id))canvas.focus({preventScroll:true});
}
function viewNodeOriginal(assetId?:Id){
  const source=assetId&&vault.get(assetId);
  if(source&&isImageAsset(source.meta))viewOriginal({root,signal:lifetime.signal},source.meta,source.bytes);
}
function nodePicture(target:PictureTarget){
  const item=editor.doc.objects[target.id];
  if(target.kind==="node"&&item?.kind==="shape"&&item.assetId)
    return {assetId:item.assetId,...item.imageSettings};
  if(target.kind==="topic"&&item?.kind==="mindmap")return item.topics[target.topicId]?.image;
}
function removePicture(target:PictureTarget){
  if(target.kind==="node")return removeNodePicture(target.id);
  const map=getMap(editor,target.id);
  if(!map||!map.topics[target.topicId]?.image||lockControlsBusy()||textOverlay.active||pictureBlocked(target))return;
  const value=withTopicImage(map,target.topicId);
  if(editor.commitEdit({label:"移除主题图片",patches:[{op:"putObject",value}]},editor.generation))canvas.focus({preventScroll:true});
}
function pictureMenu(target:PictureTarget,run:(fn:()=>void)=>()=>void,label?:MenuEntry){
  const picture=nodePicture(target);
  const command=(key:string,label:string,fn:()=>void):MenuEntry=>({key,label,run:run(fn),shortcut:shortcutLabel(key)});
  return menuBranch("node-content",tr("文字与图片"),[
    label,command("node-image",picture?tr("替换节点图片…"):tr("添加节点图片…"),()=>openPicturePicker(target)),
    picture?command("node-image-settings",tr("图片设置…"),()=>editPicture(target)):undefined,
    picture?{...command("node-image-only",tr("仅图片（无边框）"),()=>editPicture(target,true)),checked:!!picture.only}:undefined,
    picture?command("node-original",tr("查看原图"),()=>viewNodeOriginal(picture.assetId)):undefined,
    picture?command("remove-node-image",tr("移除节点图片"),()=>removePicture(target)):undefined,
  ]);
}
function pictureActions(parent:HTMLElement,owner:HTMLElement,target:PictureTarget){
  const group=node("div",undefined,"node-picture-actions"),picture=nodePicture(target);
  if(!webJoin)actionButton(group,owner,picture?tr("替换节点图片"):tr("添加节点图片"),()=>openPicturePicker(target),{glyph:"image"});
  if(picture){
    actionButton(group,owner,tr("图片设置"),()=>editPicture(target));
    actionButton(group,owner,tr("查看原图"),()=>viewNodeOriginal(picture.assetId));
    actionButton(group,owner,tr("移除节点图片"),()=>removePicture(target)).dataset.action="delete";
  }
  parent.append(group);
}
function pictureFocus(target:PictureTarget):PictureFocus|undefined{
  const item=editor.doc.objects[target.id];
  if(item?.kind==="shape"&&item.assetId&&target.kind==="node"){
    const asset=editor.doc.assets[item.assetId];
    if(isImageAsset(asset))return {box:flowImageBox(item,asset),assetId:asset.id,localScale:1};
  }
  if(item?.kind!=="mindmap"||target.kind!=="topic")return;
  const image=item.topics[target.topicId]?.image;
  if(!image)return;
  const shown=topicAppearanceMap(item)??mind.displayMap(item);
  const row=topicBox(shown,target.topicId,motion.topics.liveRows(item.id));
  const localScale=(shown.scale??1)*(shown.boardTransform?.scale??1);
  if(!row)return;
  const {picture:box,label}=topicContentBoxes(row,localScale);
  if(box&&box.width>0&&box.height>0)return {box,localScale,assetId:image.assetId,
    maxWidth:!image.only&&row.topic.appearance?.width?label.width/localScale:undefined};
}
function pictureHit(p:Point){
  const {hit,point}=pickArea(p,false);
  if(!hit||hit.summary||editor.groupAt(hit.group.id))return;
  const target=pictureTarget(editor.doc.objects[hit.group.id],hit.topicId);
  const info=target&&pictureFocus(target);
  if(!info)return;
  const {x,y}=worldToLocal(point,info.box);
  if(x>=0&&x<=info.box.width&&y>=0&&y<=info.box.height)return target;
}
function placePictureGrips(){
  const target=pictureGrips.target;
  if(!target)return;
  const allowed=editor.selectedIds.length===1&&editor.selection===target.id&&editablePictureTarget(editor,target)&&
    (target.kind==="node"||singleTopicSelection()?.topicId===target.topicId);
  if(!allowed){pictureGrips.select();return;}
  const show=!picturePreview&&!editor.busy&&!textOverlay.active&&!mindDraft&&!outlineEditor.active&&!flow.working&&
    !inkArmed&&!textArmed&&!paths.mode&&!space&&editor.tool==="select";
  pictureGrips.render(show?pictureFocus(target):undefined,editor.camera,editor.doc);
}
function editPicture(target:PictureTarget,toggle=false,resizedWidth?:number){
  if(lockControlsBusy()||textOverlay.active||pictureBlocked(target))return;
  const {id}=target,{doc,generation}=editor,item=doc.objects[id],image=nodePicture(target);
  if(!image)return;
  const asset=doc.assets[image.assetId];
  if(!isImageAsset(asset))return;
  const current=()=>doc===editor.doc&&generation===editor.generation&&editablePictureTarget(editor,target)&&!reopening;
  const initial=nodeImageOptions(image);
  const candidate=(settings:NodeImageSettings)=>{
    if(item.kind==="shape")return withFlowPicture(item,asset,settings);
    if(item.kind==="mindmap"&&target.kind==="topic")
      return withTopicImage(item,target.topicId,{assetId:asset.id,pixelWidth:asset.pixelWidth,pixelHeight:asset.pixelHeight,...settings});
  }
  let next:ShapeObject|MindMap|undefined;
  const apply=()=>!!next&&current()&&(next===item||editor.commitEdit({label:"设置节点图片",patches:[{op:"putObject",value:next}]},generation));
  if(toggle||resizedWidth!==undefined){
    next=candidate(nodeImageOptions(resizedWidth!==undefined?{only:initial.only,width:resizedWidth}:
      {...initial,only:initial.only?undefined:true}));
    if(!apply())showCanvasNotice(tr("无法应用图片设置，请检查节点和连线。"));
    canvas.focus({preventScroll:true});return;
  }
  const frame=target.kind==="topic"&&item.kind==="mindmap"?topicBox(item,target.topicId)?.box:item.kind==="shape"?item:undefined;
  const left=!!frame&&worldToScreen({x:frame.at.x+frame.width/2,y:frame.at.y},editor.camera).x>width/2;
  const display=(value?:BoardObject)=>{
    picturePreview=value?{ids:[id],objects:new Map([[id,value]])}:undefined;
    scenePatchDirty=true;assetPaintChanged();
  };
  configurePicture({root,signal:lifetime.signal,flow:item.kind==="shape",left,asset,initial,apply,
    original:()=>viewNodeOriginal(asset.id),
    finish:()=>{display();if(!lifetime.signal.aborted)canvas.focus({preventScroll:true})},
    preview:settings=>{
      if(!current()){display();return;}
      next=settings.only===initial.only&&settings.size===initial.size&&settings.width===initial.width&&
        (item.kind==="shape"||item.kind==="mindmap")?item:candidate(settings);
      if(!next)return;
      display(next);
      if(next.kind==="shape"&&item.kind==="shape"){
        const shape=next,grown=shape.width>item.width||shape.height>item.height;
        const conflict=grown&&projector.query(boxBounds(shape)).some((g:DrawGroup)=>
          g.id!==id&&!g.section&&doc.objects[g.id]?.kind!=="connector"&&boxIntersectsRect(shape,g.bounds));
        return {...flowImageBox(shape,asset),conflict};
      }
      if(next.kind==="mindmap"&&target.kind==="topic"){
        const row=topicBox(next,target.topicId),k=(next.scale??1)*(next.boardTransform?.scale??1);
        const box=row&&topicContentBoxes(row,k).picture;
        if(box)return {width:box.width/k,height:box.height/k};
      }
      return pictureSize(asset,settings);
    }});
}
ui.on("tool-image","click",()=>{stickers.dismiss();if(mind.armed)exitMind();setFlowMode();setInkMode(false);armText(false);openPicturePicker();});
listen(imagePicker,"cancel",()=>{picturePickerTarget=undefined;});
ui.on("image-picker","change",()=>{
  const file=imagePicker.files?.[0],target=picturePickerTarget;imagePicker.value="";picturePickerTarget=undefined;
  if(!file||target&&target.generation!==editor.generation)return;
  if(target?.current&&!target.current()){
    if("id" in target.placement)pictureBlocked(target.placement);
    return;
  }
  if(target)canvas.focus({preventScroll:true});
  importPicture(file,target?.placement??{kind:"standalone",at:screenToWorld({x:width/2-62,y:height/2-45},editor.camera)});
});
function importPicture(file:PictureSource,placement:PicturePlacement){
  if(lifetime.signal.aborted||reopening||closingDesktop||textOverlay.active||ink.drawing)return false;
  const target="id" in placement?placement:undefined;
  if(target&&(activeNote()||outlineEditor.active||pictureBlocked(target)))return false;
  const size=file instanceof Uint8Array?file.byteLength:file.size;
  if(size>MAX_BOARD_ASSET_BYTES){clipboardStatus(tr("图片和附件合计超过 192 MiB，请减少文件或拆分画板。"),true);return false;}
  const generation=editor.generation,valid=target&&watchPictureTarget(editor,target,()=>mind.selected);
  const queued=pictureImports.enqueue(size,signal=>readPicture(file,placement,generation,signal,valid),MAX_BOARD_ASSET_BYTES);
  if(queued)savedHint=undefined;
  else{pictureBackpressure=true;showCanvasNotice(pictureQueueMessage);}
  updateStatus();
  return queued;
}
function pictureImportNotice(sticker:Sticker|undefined,placement:PicturePlacement,target:PictureTarget|undefined,replacing:boolean){
  if(sticker)void saveStickers({kind:"used",id:sticker.id}).then(({recent})=>stickers.onRecent?.(recent))
    .catch(()=>showCanvasNotice(tr("无法保存最近使用的贴画")));
  const message=sticker?tr("已放置贴画"):placement.kind==="standalone"?tr("图片已嵌入"):target?tr("节点图片已更新"):tr("已创建图片流程节点");
  if(target)showCanvasNotice((replacing?tr("已替换图片"):tr("已添加图片"))+keyHint("undo",tr("撤销")));
  savedHint=recovery?message:message+tr("，画板未保存");recovery?.flush();
}
async function readPicture(file:PictureSource,placement:PicturePlacement,generation:symbol,signal:AbortSignal,valid?:()=>boolean){
  const current=()=>!signal.aborted&&!lifetime.signal.aborted&&generation===editor.generation;
  const target="id" in placement?placement:undefined;
  try{
    const sticker="preview" in file?file:undefined;
    const before=target&&editor.doc.objects[target.id];
    const replacing=before?.kind==="shape"?before.assetId:before?.kind==="mindmap"&&target?.kind==="topic"&&before.topics[target.topicId]?.image?.assetId;
    const size=file instanceof Uint8Array?file.byteLength:file.size;
    let original:Uint8Array|undefined;
    const options={editor,vault,expected:generation,at:"at" in placement?placement.at:{x:0,y:0},
      read:async()=>original??=file instanceof Uint8Array?file:sticker?.hash?await readSticker(sticker.id,sticker.hash):
        new Uint8Array(await ("preview" in file?file.preview:file).arrayBuffer()),
      decode:(bytes:Uint8Array,header:Parameters<typeof decodeBrowserImage>[1])=>decodeBrowserImage(bytes,header,{signal}),
      dispose:releaseBitmap,isCurrent:()=>current()&&!reopening&&!closingDesktop&&!textOverlay.active&&!ink.drawing&&
        (!valid||!activeNote()&&!outlineEditor.active&&valid())};
    const place=()=>sticker?importSticker(options):placement.kind==="standalone"?importStandalone(options,placement.size):
      placement.kind==="topic"?importTopicImage(options,placement.id,placement.topicId):
      importFlowImage(options,placement.kind==="node"?placement.id:undefined);
    const result=await largeImports.run(options.isCurrent,async()=>await place()??null,size>MAX_IMAGE_BYTES?"bytes":undefined);
    if(!current()){if(result)releaseBitmap(result.handle);return;}
    if(result){
      if(target&&before===result.image){releaseBitmap(result.handle);return;}
      imageCache.add(result.asset.id,result.handle);
      pictureImportNotice(sticker,placement,target,Boolean(replacing));
    }
    else if(result===null&&!reopening){
      if(target&&pictureBlocked(target)||valid&&!valid())return;
      clipboardStatus(tr("图片导入未完成"),true);
    }
  }catch(error){if(current()&&(!valid||valid()))clipboardStatus(tr("导入失败：")+imageFailureReason(error),true);}
}
function linkIncoming(file:File){
  return desktopFiles&&!pictureFile(file)&&referenceMode()&&!ui.shareButton.read().active;
}
async function readCanvasFiles(files:readonly File[],signal:AbortSignal,current:()=>boolean){
  const imported:(ImportedFile|ImportedReference)[]=[];
  let total=0;
  if(desktopEncrypted&&files.some(linkIncoming)&&!window.confirm(tr("外部文件不受画板密码保护。")))return;
  for(const file of files){
    if(!current())return;
    if(linkIncoming(file)){
      let reference=await externalFiles.fromDrop(file);
      if(!current())return;
      if(!reference){
        const choice=await missingSource(file.name,signal);
        if(!choice||!current())return;
        if(choice==="pick"){
          reference=await externalFiles.pick();
          if(!reference||!current())return;
        }
      }
      if(reference){imported.push({name:reference.path.split("/").pop()!,size:file.size,reference});continue;}
    }
    checkAssetSize(total+=file.size);
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(!current())return;
    if(!pictureFile(file)){imported.push({name:file.name,bytes});continue;}
    const header=await largeImports.run(current,()=>vault.inspectImage(bytes));
    if(!header||!current())return;
    const decoded=await decodeBrowserImage(bytes,header,{signal});
    releaseBitmap(decoded.handle);
    imported.push({name:file.name,bytes,image:{mime:header.mime,pixelWidth:decoded.width,pixelHeight:decoded.height}});
  }
  return imported;
}
function importCanvasFiles(files:readonly File[],at:Point,imageSize:ImagePlacementSize){
  if(lite()&&!obsidian&&files.some(file=>!pictureFile(file))){proHint();return;}
  if(files.length===1&&pictureFile(files[0])){importPicture(files[0],{kind:"standalone",at,size:imageSize});return;}
  if(lifetime.signal.aborted||reopening||closingDesktop||textOverlay.active||ink.drawing)return;
  const size=files.reduce((total,file)=>total+(linkIncoming(file)?0:file.size),0);
  if(size>MAX_BOARD_ASSET_BYTES){clipboardStatus(tr("图片和附件合计超过 192 MiB，请减少文件或拆分画板。"),true);return;}
  const warning=files.some(file=>pictureFile(file)&&file.size>MAX_IMAGE_BYTES)?"bytes":size>MAX_TOTAL_ASSET_BYTES?"total":undefined;
  const expected=editor.generation;
  if(pictureImports.enqueue(size,async signal=>{
    const current=()=>!signal.aborted&&expected===editor.generation&&!reopening&&!closingDesktop&&!textOverlay.active&&!ink.drawing;
    try{
      const imported=await largeImports.run(current,()=>readCanvasFiles(files,signal,current),warning);
      if(!imported||!current())return;
      const committed=await largeImports.run(current,()=>commitCanvasFiles(editor,vault,imported,at,expected,imageSize));
      if(committed&&current()){
        savedHint=imported.length===1?tr("已添加附件"):tr("已添加 ")+imported.length+tr(" 个文件");
        recovery?.flush();
      }
    }catch(error){if(current())clipboardFailure(tr("无法添加文件"),error,true);}
  },MAX_BOARD_ASSET_BYTES))savedHint=undefined;
  else clipboardStatus(tr("文件导入队列已满。请稍后重试。"),true);
  updateStatus();
}
// Only the drawing surface accepts plain text. Inputs and rich text editors
// handle their own drops, and file payloads may include a text path as well.
function canvasTextDrag(e:DragEvent){
  const types=e.dataTransfer?.types;
  return e.target===canvas&&!e.defaultPrevented&&(types?.includes("text/plain")||types?.includes("text/uri-list"))&&!types.includes("Files");
}
function dropCanvasText(text:string,at:Point){
  const normalized=normalizeBreaks(text);
  if(!normalized.trim())return;
  if(normalized.length>MAX_TEXT_LENGTH){
    clipboardStatus(tr("文字过长：最多 ")+MAX_TEXT_LENGTH+tr(" 个字符。"),true);return;
  }
  if(textOverlay.inComposition||reopening||closingDesktop||editor.busy||ink.drawing)return;
  textOverlay.finishOutside(null);
  if(textOverlay.active)return;
  activateSelectionTool();
  const card=newPastedSticky(at,normalized);
  if(!editor.commitEdit({label:tr("拖入文字"),patches:[{op:"putObject",value:card}]},editor.generation,[card.id])){
    clipboardStatus(tr("当前画板暂时无法插入文字。"),true);return;
  }
  clipboardStatus(tr("已拖入文字"));
  canvas.focus({preventScroll:true});
}
listen(viewport,"dragover",e=>{
  if(e.target instanceof Element&&e.target.closest("[data-sticker-ui]"))return;
  if(e.dataTransfer&&(e.dataTransfer.types.includes("Files")||canvasTextDrag(e))){
    e.preventDefault();e.dataTransfer.dropEffect="copy";
  }
});
listen(viewport,"drop",e=>{
  if(editor.readOnly){e.preventDefault();return;}
  if(e.target instanceof Element&&e.target.closest("[data-sticker-ui]"))return;
  if(!e.dataTransfer||e.defaultPrevented)return;
  const drop=droppedWebData(e.dataTransfer);
  if(!drop.files.length&&!drop.roots.length&&!canvasTextDrag(e))return;
  e.preventDefault();
  const b=canvas.getBoundingClientRect();
  const screen={x:e.clientX-b.left,y:e.clientY-b.top};
  importCanvasTransfer(drop,screenToWorld(screen,editor.camera),{
    screen,onCanvas:e.target===canvas,text:drop.files.length?"":e.dataTransfer.getData("text/plain")
  });
});
// A site can contain notes, and a note can own images or attachments. Route
// the whole batch before falling back to independent files in either entry.
function importWebTransfer(transfer:WebDrop,at:Point,drop?:{screen:Point}){
  if(textOverlay.inComposition||editor.busy||ink.drawing||reopening||closingDesktop)return;
  textOverlay.finishOutside(null);
  const screen=drop?.screen??worldToScreen(at,editor.camera);
  const expected=editor.generation,hit=editor.doc.objects[targetAt(screen)??""];
  const target=isWeb(hit)&&hit.web.kind==="empty"&&!editor.isLocked(hit.id)?hit:
    {x:at.x-webSize.width/2,y:at.y-webSize.height/2};
  const current=()=>expected===editor.generation&&!reopening&&!closingDesktop&&!lifetime.signal.aborted&&!editor.readOnly;
  void webFromDrop(transfer).then(draft=>{
    if(!draft||!current()||textOverlay.active||ink.drawing)return;
    if(draft.kind==="files"){void importMarkdown(draft.entries,at);return;}
    activateSelectionTool();
    return largeImports.run(current,()=>putWeb(draft,target,expected,drop?"reload":"preview"));
  }).catch(error=>{if(current())clipboardFailure(tr("无法导入网页"),error,true);});
}
function importCanvasTransfer(transfer:WebDrop,at:Point,drop?:{screen:Point;onCanvas:boolean;text:string}){
  const {files,roots}=transfer,file=files[0];
  if(roots.some(r=>r.isDirectory)||files.some(f=>htmlPath(f.name))||!file&&transfer.link)return importWebTransfer(transfer,at,drop);
  if(drop?.onCanvas&&readyForWidgets()&&files.every(pictureFile)){
    const card=editor.doc.objects[targetAt(drop.screen)??""];
    if(isTierCard(card)&&tierEditable(card)){
      const slot=tierDrop(card,at);
      if(slot){
        editor.select(card.id);
        if(file)void addTierImages(card,files,slot);
        else openTierEditor(card,{kind:"add",row:slot.row},drop.text);
        return;
      }
    }
  }
  if(!file){if(drop)dropCanvasText(drop.text,at);return;}
  if(files.some(markdownFile)){
    textOverlay.finishOutside(null);
    void importMarkdown(suppliedFiles(files),at);
  }else if(drop&&files.length===1&&pictureFile(file)){
    const {hit}=pickArea(drop.screen,false);
    const target=hit&&pictureTarget(editor.doc.objects[hit.group.id],hit.topicId);
    importPicture(file,target||{kind:"standalone",at});
  }else importCanvasFiles(files,at,drop?"fit":"original");
}
// Clipboard shortcuts belong only to the canvas. Property/text fields keep native behavior.
function canvasClipboardReady(copyOnly=false){
  if(editor.readOnly&&!copyOnly)return false;
  const preview=editor.preview;
  const groupCopy=copyOnly&&editor.draggingObjects&&editor.doc.flowGroups&&preview&&
    preview.ids.length===editor.selectedIds.length&&preview.ids.every((id,i)=>id===editor.selectedIds[i])&&editor.selectedIds.some(id=>flowGroupOf(editor.doc,id));
  return document.activeElement===canvas&&!reopening&&!textOverlay.active&&!desktopProperties?.detail&&!ganttSelection.current&&!flow.selectedWaypoint&&!paths.mode&&!ink.drawing&&(!editor.busy||copyOnly&&(editor.pathTransforming||editor.resizingText||groupCopy))&&!textPointer&&!flow.working&&!mind.pointer&&arrangeMenu.hidden;
}
function trustedCanvasClipboard(event:ClipboardEvent,copyOnly=false):boolean{
  return event.isTrusted&&event.cancelable&&!event.defaultPrevented&&event.target===canvas&&!!canvasClipboardReady(copyOnly);
}
function showCanvasNotice(message:string){
  clearTimeout(noticeTimer);
  temporaryNotice=message;
  noticeTimer=setTimeout(()=>{temporaryNotice=undefined;updateStatus();},4000);
}
function clipboardStatus(message:string,announce=false){
  savedHint=message;
  if(announce)showCanvasNotice(message);
  if(outlineEditor.active){
    clearTimeout(outlineNoticeTimer);
    ui.patch("mind-workbench-status",{hidden:false,caption:message});
    outlineNoticeTimer=setTimeout(()=>ui.patch("mind-workbench-status",{hidden:true,caption:""}),4000);
  }
  updateStatus();
}
function clipboardFailure(message:string,error:unknown,announce=false){
  clipboardStatus(error instanceof Error?message+"："+imageFailureReason(error):message,announce);
}
function imageFailureReason(error:unknown):string{
  if(error instanceof AssetCapacityError)return vault.capacityMessage(error,editor.doc.assets);
  if(error instanceof AssetLimitError)return error.reason==="pixels"?tr("图片超过 268,435,456 像素，请缩小后再添加。"):
    tr("图片和附件合计超过 192 MiB，请减少文件或拆分画板。");
  return error instanceof Error?error.message:tr("无法读取图片。");
}
function copyAsMarkdown(id:Id,topicId?:Id){
  if(lockControlsBusy()||textOverlay.active||editor.isHidden(id))return;
  const item=objectById(editor.doc,id);
  if(!item)return;
  return copyMarkdown(()=>item.kind==="mindmap"?mindMapMarkdown(item,topicId):isCard(item)&&item.content.kind==="markdown"?item.label:undefined);
}
async function copyMarkdown(read:()=>string|undefined,message=tr("已复制为 Markdown"),announce=false){
  const generation=editor.generation;
  const current=()=>!lifetime.signal.aborted&&generation===editor.generation;
  try{
    const source=read();
    if(source===undefined)return;
    if(!source){clipboardStatus(tr("Markdown 文档为空。"));return;}
    await writePlainClipboard(source);
    if(current())clipboardStatus(message,announce);
  }catch(error){if(current())clipboardFailure(tr("无法复制 Markdown"),error,announce);}
}
async function activateStickyLink(link:string,open:boolean){
  const generation=editor.generation;
  const current=()=>!lifetime.signal.aborted&&generation===editor.generation;
  try{
    if(open){
      const href=stickyLinkHref(link);
      if(!href)return;
      if(windows||android||mac)await openNativeStickyLink(href);
      else if(obsidian)obsidian.website(href);
      else window.open(href,"_blank","noopener,noreferrer");
    }else{
      await writePlainClipboard(link);
      if(current())clipboardStatus(tr("已复制链接"),true);
    }
  }catch(error){if(current())clipboardFailure(open?tr("打开链接失败"):tr("复制链接失败"),error,true);}
}
async function copyCode(source:string,kind?:"calculator"){
  const generation=editor.generation;
  const current=()=>!lifetime.signal.aborted&&generation===editor.generation;
  try{
    await writePlainClipboard(source);
    if(!current())return false;
    clipboardStatus(kind?tr("已复制"):tr("已复制代码"));return true;
  }catch(error){
    if(current())clipboardFailure(kind?tr("复制失败"):tr("复制代码失败"),error);
    return false;
  }
}
function writePlainClipboard(source:string,confirmed=false){
  if(!confirmed&&!allowPrivateCopy())throw new Error(tr("取消"));
  selectionClipboard.cancel();
  if(nativeWrite)return writeNativeText(source);
  const clipboard=navigator.clipboard;
  if(typeof clipboard?.writeText==="function")return clipboard.writeText(source);
  copyThroughEvent({text:source});
}
function writeCanvasClipboard(contents:ClipboardContents){
  if(!allowPrivateCopy())throw new Error(tr("取消"));
  if(nativeWrite)return writeNativeText(contents.text,contents.html);
  const clipboard=navigator.clipboard;
  if(typeof clipboard?.write==="function"&&typeof ClipboardItem==="function")return writeClipboardContents(clipboard,contents);
  copyThroughEvent(contents);
}
function convertTextObject(id:Id,target:keyof typeof textConversionLabels){
  if(lockControlsBusy()||textOverlay.active||paths.mode||flow.working||editor.selectedIds.length!==1||editor.selection!==id)return;
  try{
    if(!convertTextAndSticky(editor,id,target))return;
    formatBar.close();canvas.focus({preventScroll:true});
    clipboardStatus(tr("已")+textConversionLabels[target]);
  }catch(error){clipboardFailure(tr("转换失败"),error);}
}
function convertMarkdownObject(id:Id,target:"markdown"|"mindmap"){
  if(lockControlsBusy()||textOverlay.active||paths.mode||flow.working||editor.selectedIds.length!==1||editor.selection!==id)return;
  try{
    if(target==="mindmap"){
      const ref=convertMarkdownToMindMap(editor,id);
      if(!ref)throw new Error(tr("当前文档无法转换。"));
      enterMind(ref);
    }else{
      const map=getMap(editor,id);
      if(map&&Object.values(map.topics).some(t=>t.date||t.task||t.work||t.note||t.completed||t.branchStructure)&&
        !window.confirm(tr("转换会用文字大纲替换脑图，日期、任务状态和分支设置等不会保留。只想导出文字可选「复制为 Markdown」。继续转换吗？")))return;
      if(!convertMindMapToMarkdown(editor,id))throw new Error(tr("当前脑图无法转换。"));
    }
    formatBar.close();canvas.focus({preventScroll:true});
    clipboardStatus(target==="mindmap"?tr("已转换为脑图"):tr("已转换为 Markdown 文档"));
  }catch(error){clipboardFailure(tr("转换失败"),error);}
}
function singleTopicSelection():TopicRef|undefined{
  const map=editor.selectedIds.length===1&&editor.selection&&getMap(editor,editor.selection);
  if(map)return focusedMapTopic(map);
}
function transferable(fragment:ClipboardFragment){
  if(!hasReferences(fragment.document))return fragment;
  if(!window.confirm(tr("复制引用可能在剪贴板中保留本机完整路径。继续吗？")))throw new Error(tr("取消"));
  return {...fragment,document:rebaseReferences(fragment.document,externalFiles.base,null)};
}
function canvasClipboard(){
  const topic=singleTopicSelection();
  const fragment=topic?captureTopicClipboard(editor.doc,topic,vault,editor.hiddenIds):
    captureClipboard(editor.doc,editor.selectedIds,vault,editor.hiddenIds,editor.selectedTopics);
  return fragment&&transferable(fragment);
}
const selectionClipboard=new SelectionClipboard();
cleanups.push(()=>selectionClipboard.dispose());
function allowPrivateCopy(){
  return !desktopEncrypted||window.confirm(tr("复制到系统剪贴板后，其他应用和剪贴板历史可能保留内容。继续吗？"));
}
for(const type of ["copy","cut","dragstart"] as const)listen(document,type,event=>{
  if(type!=="dragstart")selectionClipboard.cancel();
  if(!allowPrivateCopy()){event.preventDefault();event.stopImmediatePropagation();}
},true);
function originalImageWriter(){
  const owner=desktopEncrypted?desktopFileId:undefined;
  return nativeWrite?(bytes:Uint8Array,mime:string,signal:AbortSignal)=>nativeWrite({[mime]:new Blob([blobBytes(bytes)],{type:mime})},signal):
    (bytes:Uint8Array,mime:string)=>copyDesktopImage(bytes,mime,owner);
}
async function copyCanvasSelection(event?:ClipboardEvent){
  if(!event&&!allowPrivateCopy())return;
  const {generation,doc,selectedIds,selectedTopics,hiddenIds}=editor;
  try{
    const original=selectedIds.length===1&&doc.objects[selectedIds[0]]?.kind==="image";
    if(original&&(windows||nativeWrite)){
      const fragment=canvasClipboard();
      const write=originalImageWriter();
      if(fragment&&await selectionClipboard.writeOriginal(fragment,write)&&generation===editor.generation){
        sounds.cue("copy");
        clipboardStatus(tr("已复制原图"),!event);
      }
      return;
    }
    const clipboard=navigator.clipboard;
    if(!nativeWrite&&(typeof clipboard?.write!=="function"||typeof ClipboardItem!=="function")){
      const fragment=canvasClipboard();
      if(!fragment)return;
      const contents=canvasClipboardContents(fragment);
      if(event?.clipboardData)setClipboardContents(event.clipboardData,contents);
      else await writeCanvasClipboard(contents);
      if(editor.generation===generation){
        sounds.cue("copy");
        clipboardStatus(fragment.topic?tr("已复制脑图节点"):tr("已复制所选对象"),!event);
      }
      return;
    }
    const topic=singleTopicSelection(),title=currentBoardTitle()+tr("-选区");
    const ranges=topic?new Map([[topic.mapId,new Set([topic.topicId])]]):
      new Map(Array.from(selectedTopics,([id,topics])=>[id,new Set(topics)] as const));
    const key=JSON.stringify([title,vault.revision,editor.visibilityRevision,selectedIds,Array.from(ranges,([id,ids])=>[id,[...ids]])]);
    const result=await selectionClipboard.write(clipboard,{doc,key,title,original,native:nativeWrite,capture:canvasClipboard,
      scene:()=>selectionScene(doc,selectedIds,hiddenIds,ranges,doc===editor.doc&&hiddenIds===editor.hiddenIds?projector:undefined)});
    if(!result||generation!==editor.generation)return;
    sounds.cue("copy");
    const nodes=topic||ranges.size&&selectedIds.every(id=>ranges.has(id));
    const message=original?tr("已复制原图"):nodes?tr("已复制脑图节点"):tr("已复制所选对象");
    clipboardStatus(result==="native"?tr("已复制对象和文字，图片不可用"):message,!event||result==="native");
  }catch(error){if(editor.generation===generation)clipboardFailure(tr("复制失败"),error,true);}
}
async function desktopClipboard(action:"copy"|"cut"|"paste",pasteAt?:Point){
  if(!canvasClipboardReady(action==="copy"))return;
  if((action==="cut"||action==="copy"&&tables.range)&&!allowPrivateCopy())return;
  if(action!=="paste"&&tables.range)return tables.writeCells(action==="cut");
  if(action==="cut"&&lite()&&advancedSelection()){proHint();return;}
  if(action==="copy")return copyCanvasSelection();
  if(action==="paste"&&pastePendingSelection(pasteAt))return;
  const topic=singleTopicSelection();
  if(action==="cut"){
    try{
      const cut=prepareClipboardCut(editor,vault,singleTopicSelection);
      if(cut)await writeClipboardCut(cut,topic);
      else clipboardStatus(tr("当前选区无法剪切"),true);
    }catch(error){clipboardFailure(tr("无法剪切所选对象"),error,true);}
    return;
  }
  const {generation,history,selectedIds,selectedTopics}=editor,range=tables.range;
  function pasteSelectionChanged(){
    const current=singleTopicSelection();
    return lifetime.signal.aborted||editor.generation!==generation||editor.history!==history||!canvasClipboardReady()||
      editor.selectedIds!==selectedIds||editor.selectedTopics!==selectedTopics||range!==tables.range||
      current?.mapId!==topic?.mapId||current?.topicId!==topic?.topicId;
  }
  try{
    const data=nativeWrite?await readNativeClipboard():await readClipboardTransfer(navigator.clipboard);
    if(pasteSelectionChanged())return;
    if(!pasteTransfer(data,pasteAt))clipboardStatus(tr("剪贴板中没有可粘贴的内容"),true);
  }catch(error){
    if(nativeWrite)clipboardFailure(tr("粘贴失败"),error,true);
    else clipboardStatus(shortcuts().changed("paste")?tr("无法读取剪贴板，请检查剪贴板权限"):tr("无法读取剪贴板，请在画布上按 Ctrl+V 粘贴"),true);
  }
}
listen(canvas,"copy",event=>{
  if(!trustedCanvasClipboard(event,true)||!editor.selectedIds.length)return;
  if(tables.copy(event))return;
  event.preventDefault();
  void copyCanvasSelection(event);
});
listen(canvas,"cut",event=>{
  if(!trustedCanvasClipboard(event)||!editor.selectedIds.length)return;
  if(tables.copy(event,true))return;
  if(lite()&&advancedSelection()){event.preventDefault();proHint();return;}
  // Event data can stage an OS copy, but has no commit acknowledgement.
  // Delete only after the clipboard confirms the write.
  let cut:ReturnType<typeof prepareClipboardCut>;
  const topic=singleTopicSelection();
  try{cut=prepareClipboardCut(editor,vault,singleTopicSelection);}catch(error){event.preventDefault();clipboardFailure(tr("无法剪切所选对象"),error);return;}
  event.preventDefault();
  if(!cut){clipboardStatus(topic&&topic.topicId===getMap(editor,topic.mapId)?.rootId?tr("根节点可以复制"):tr("当前选区无法剪切"));return;}
  let clipboard:Clipboard|undefined;
  try{clipboard=window.navigator?.clipboard;}catch{/* unavailable in this origin */}
  if(!nativeWrite&&(typeof clipboard?.write!=="function"||typeof ClipboardItem!=="function")){
    try{
      if(event.clipboardData){setClipboardContents(event.clipboardData,canvasClipboardContents(transferable(cut.fragment),hasReferences(cut.fragment.document)?undefined:cut.payload));clipboardStatus(tr("当前环境仅提交复制，未剪切"));}
      else clipboardStatus(tr("此环境不支持剪切；所选对象未删除"));
    }catch(error){clipboardFailure(tr("此环境不支持剪切；所选对象未删除"),error);}
    return;
  }
  void writeClipboardCut(cut,topic);
});
async function writeClipboardCut(cut:NonNullable<ReturnType<typeof prepareClipboardCut>>,topic?:TopicRef){
  selectionClipboard.cancel();
  const map=topic&&getMap(editor,topic.mapId),parent=map&&topic?parentIndex(map).get(topic.topicId):undefined;
  try{
    const contents=canvasClipboardContents(transferable(cut.fragment),hasReferences(cut.fragment.document)?undefined:cut.payload);
    if(nativeWrite)await writeNativeText(contents.text,contents.html);
    else await writeClipboardContents(navigator.clipboard,contents);
    if(paths.mode||ink.drawing||reopening||textOverlay.active||mind.pointer||!cut.remove()){
      clipboardStatus(tr("选择、锁定或画板已变化，未删除对象"));return;
    }
    if(topic&&parent)enterMind({mapId:topic.mapId,topicId:parent});
    clipboardStatus(topic?tr("已剪切脑图节点"):tr("已剪切所选对象"));
  }catch(error){clipboardFailure(tr("剪贴板写入失败，未删除对象"),error,true);}
}
function pasteWithAssets(paste:()=>void){
  const {generation,history}=editor;
  const current=()=>generation===editor.generation&&history===editor.history&&!reopening&&!closingDesktop&&!lifetime.signal.aborted;
  void largeImports.run(current,paste).catch(error=>{
    if(current())clipboardFailure(tr("无法粘贴画布对象"),error,true);
  });
}
function pasteAsChild(fragment:ClipboardFragment,target:TopicRef){
  pasteWithAssets(()=>{
    const ref=pasteTopicClipboard(editor,fragment,target,vault);
    if(!ref){clipboardStatus(tr("无法粘贴到此节点"));return;}
    enterMind(ref);clipboardStatus(tr("已粘贴为子节点"));
  });
}
async function topicClipboardAction(action:"cut"|"copy"|"paste",ref:TopicRef){
  const current=singleTopicSelection();
  if(!canvasClipboardReady()||current?.mapId!==ref.mapId||current.topicId!==ref.topicId)return;
  if(action==="cut"&&!allowPrivateCopy())return;
  const generation=editor.generation;
  try{
    const clipboard=navigator.clipboard;
    if(action==="cut"){
      const cut=prepareClipboardCut(editor,vault,singleTopicSelection);
      if(cut)await writeClipboardCut(cut,ref);
    }else if(action==="copy"){
      await copyCanvasSelection();
    }else{
      if(!nativeWrite&&!clipboard){clipboardStatus(tr("请用键盘快捷键操作剪贴板"));return;}
      const transfer=nativeWrite?await readNativeClipboard():undefined;
      const source=transfer?{text:transfer.getData("text/plain"),html:transfer.getData("text/html")}:await readClipboardContents(clipboard!);
      const target=singleTopicSelection();
      if(generation!==editor.generation||!canvasClipboardReady()||target?.mapId!==ref.mapId||target.topicId!==ref.topicId)return;
      const {payload,rows}=source?readCanvasClipboard(source):{};
      const fragment=payload?decodeClipboard(payload):undefined;
      if(fragment?.topic)pasteAsChild(fragment,ref);
      else if(rows)pasteCanvasValue("",{rows});
      else clipboardStatus(tr("剪贴板中没有可粘贴的脑图节点"));
    }
  }catch(error){clipboardFailure(tr("无法读取或写入剪贴板"),error);}
}
let pastePointer:{point:Point;generation:symbol}|undefined;
function paintPlacement(portFeedback=false){
  if(!placement.active&&!stickers.armed)return;
  const pointer=resizablePlacement()||stickers.armed?textPointer:undefined;
  const suspended=portFeedback||space||editor.busy||reopening||ink.drawing||!!rightPress||textOverlay.active||
    !!paths.pointer||!!mind.pointer?.moving||(!pointer&&!!textPointer?.moved);
  if(stickers.armed)stickers.preview(suspended?undefined:textPointer?.current??pastePointer?.point);
  else placement.paint(editor.camera,suspended,pointer?{...pointer,dragged:Boolean(pointer.moved)}:flow.shapePointer,editor.activeGrid);
}
function rememberPastePointer(event:PointerEvent|WheelEvent,point:Point){
  pastePointer=!("pointerType" in event&&event.pointerType==="touch")&&point.x>=0&&point.y>=0&&point.x<width&&point.y<height?{point,generation:editor.generation}:undefined;
  placement.track("pointerType" in event&&event.pointerType==="pen"?undefined:pastePointer?.point);
  if(flow.mode!=="connect")paintPlacement();
}
listen(canvas,"pointerdown",event=>rememberPastePointer(event,local(event)));
listen(canvas,"pointerleave",e=>{
  pastePointer=undefined;
  stickers.hidePreview();
  if(!(cardArmed==="sticky"&&e.relatedTarget instanceof Node&&stickyPalette.contains(e.relatedTarget)))placement.track();
});
ui.on("sticky-palette","pointerleave",e=>{if(e.relatedTarget!==canvas)placement.track();});
ui.on("sticky-palette","keydown",e=>{
  if(e.key==="Escape"){e.preventDefault();armText(false);canvas.focus({preventScroll:true});}
});
listen(window,"blur",()=>{pastePointer=undefined;placement.track();});
listen(canvas,"blur",()=>{pastePointer=undefined;});
function pastePendingSelection(pasteAt?:Point){
  const fragment=selectionClipboard.pending;
  if(!fragment)return false;
  pasteCanvasValue("",{fragment},false,pasteAt);
  return true;
}
listen(canvas,"paste",event=>{
  const data=event.clipboardData;
  if(!trustedCanvasClipboard(event))return;
  if(nativeWrite){event.preventDefault();void desktopClipboard("paste");return;}
  if(!data)return;
  // Ctrl+V can arrive before a large PNG has finished encoding.
  if(pastePendingSelection()){event.preventDefault();return;}
  if(pasteTransfer(data))event.preventDefault();
});
function pasteTransfer(data:DataTransfer,pasteAt?:Point):boolean{
  const plain=data.getData("text/plain");
  let contents:CanvasClipboardData;
  const html=data.types?.includes("text/html")?data.getData("text/html"):undefined;
  try{contents=readCanvasClipboard({text:plain,html});}
  catch(error){clipboardFailure(tr("无法读取剪贴板脑图或画布对象"),error,true);return true;}
  const canvasObject=Boolean(contents.payload||contents.rows);
  // A canvas envelope takes precedence over its preview files.
  const transfer=canvasObject?undefined:transferredFiles(data);
  if(transfer&&(!transfer.files.length||transfer.files.length===1&&transfer.files[0].type==="image/png")){
    const original=clipboardAnimation(html);
    if(original)transfer.files[0]=original;
  }
  if(transfer&&(transfer.files.length||transfer.roots.length)){
    if(webJoin)return true;
    pasteCanvasValue("",{transfer},false,pasteAt);
    return true;
  }
  if(!pasteAt&&tables.paste(plain,data,canvasObject))return true;
  const markdownSource=!canvasObject&&data.types?.includes("text/markdown")?data.getData("text/markdown"):"";
  const value=markdownSource||plain||(data.types?.includes("application/json")?data.getData("application/json"):"");
  if(!canvasObject&&!value.trim())return false;
  pasteCanvasValue(value,contents,Boolean(markdownSource),pasteAt);
  return true;
}
function preparePastedFragment(payload?:string,fragment?:ClipboardFragment){
  try{
    if(payload)fragment=decodeClipboard(payload);
    if(fragment&&hasReferences(fragment.document)){
      if(ui.shareButton.read().active)throw new Error(tr("共享前请将外部引用转为附加。"));
      if(attachments(fragment.document).some(o=>o.reference?.kind==="relative")&&
        !window.confirm(tr("无法确定原位置，是否按本画板目录保留相对引用？")))return;
      fragment={...fragment,document:rebaseReferences(fragment.document,undefined,externalFiles.base)};
    }
    return {fragment};
  }
  catch(error){clipboardFailure(tr("剪贴板中的画布对象无法读取"),error);return;}
}
function pasteCanvasPicture(fragment?:ClipboardFragment,transfer?:WebDrop,pasteAt?:Point){
  const files=transfer?.files??[];
  const card=!pasteAt&&editor.selectedIds.length===1?editor.doc.objects[editor.selectedIds[0]]:undefined;
  if(isTierCard(card)&&tierEditable(card)){
    const photos=fragment?copiedTierImages(fragment):files.every(pictureFile)?files:undefined;
    if(photos?.length){void addTierImages(card,photos);return true;}
  }
  const picture=picturePaste(editor,singleTopicSelection(),files,fragment,pasteAt,pictureFile);
  if(picture){importPicture(picture.source,picture.target);return true;}
  return false;
}
function preparePastedText(normalized:string,markdown:boolean){
  const json=pastedJsonDocument(normalized);
  if(json===null){clipboardStatus(tr("格式化后的 JSON 超过文档长度上限，请分段粘贴。"),true);return;}
  const source=json??(markdown?undefined:pastedMarkdownTable(normalized));
  if(source!==undefined){normalized=source;markdown=true;}
  const limit=markdown?MAX_CARD_TEXT:MAX_TEXT_LENGTH;
  if(normalized.length>limit){
    savedHint=tr("文字过长：最多 ")+limit+tr(" 个字符。");updateStatus();return;
  }
  return {normalized,markdown,json};
}
function pasteCanvasValue(value:string,{payload,rows,fragment,transfer}:CanvasClipboardData&{fragment?:ClipboardFragment;transfer?:WebDrop},markdown=false,pasteAt?:Point){
  if(webJoin&&transfer)return;
  const prepared=preparePastedFragment(payload,fragment);
  if(!prepared)return;
  fragment=prepared.fragment;
  if(lite()){
    if(fragment&&Object.values(fragment.document.objects).some(professionalObject)){proHint();return;}
    markdown=false;
  }
  const target=!pasteAt&&(fragment?.topic||rows)?singleTopicSelection():undefined;
  if(fragment&&target){pasteAsChild(fragment,target);return;}
  if(!rows&&!tables.range&&!outlineEditor.active&&!activeNote()&&pasteCanvasPicture(fragment,transfer,pasteAt))return;
  let normalized=normalizeBreaks(value);
  let json:string|null|undefined;
  if(!transfer&&!fragment&&!rows){
    const content=preparePastedText(normalized,markdown);if(!content)return;
    ({normalized,markdown,json}=content);
  }
  const generation=editor.generation;
  const at=pasteAt??pastePosition(generation);
  if(rows)return pasteTopicRows(rows,at,target);
  activateSelectionTool();
  if(transfer)importCanvasTransfer(transfer,at);
  else if(fragment){
    const copied=fragment;
    pasteWithAssets(()=>{
      if(pasteClipboard(editor,vault,copied,{anchor:at,expected:generation}))clipboardStatus(tr("已粘贴画布对象"));
    });
  }else{
    const card=markdown?newCard("markdown",at,normalized):newPastedSticky(at,normalized);
    const name=cardName(card.content.kind);
    if(editor.commitEdit({label:tr("粘贴")+name,patches:[{op:"putObject",value:card}]},generation,[card.id])){
      if(json)revealCanvasBox({...card,height:Math.min(card.height,Math.max(120,(height-140)/editor.camera.zoom))});
      clipboardStatus(tr("已粘贴")+name);
    }
  }
}
function pastePosition(generation:symbol){
  const last=pastePointer?.generation===generation?pastePointer.point:undefined;
  const screen=last&&last.x<width&&last.y<height?last:{x:width/2,y:height/2};
  return screenToWorld(screen,editor.camera);
}
function pasteTopicRows(rows:NonNullable<CanvasClipboardData["rows"]>,at:Point,target?:TopicRef){
  try{
    const imported=importTopicRows(editor,rows,at,{target,label:"粘贴 XMind 脑图"});
    if(imported){enterMind(imported);clipboardStatus(target?tr("已粘贴 XMind 子主题"):tr("已粘贴 XMind 脑图"),true);}
    else clipboardStatus(tr("无法粘贴到此画板或主题"),true);
  }catch(error){clipboardFailure(tr("无法粘贴 XMind 脑图"),error,true);}
}
async function createProjectWindow(withPractice=false){
  if(!desktopFiles)return false;
  try{await newDesktopProject(withPractice);return true;}
  catch(error){savedHint=tr("新建窗口失败 · ")+(error instanceof Error?error.message:String(error));updateStatus();return false;}
}
function dismissWelcome(){
  if(ui.onboarding.read()==="welcome")ui.onboarding.set(undefined);
}
// First-run onboarding and the settings controls use the same native snapshot.
const {startupPlacement,startupPreferences}=setupBoardStartup();
function setupBoardStartup(){
  const startupPlacement=desktopFiles?restoreDesktop():undefined;
  const startupPreferences=desktopFiles?desktopProjectPreferences():undefined;
  if(startupPreferences){
    let startedWorking=false;
    const startWorking=()=>{startedWorking=true;dismissWelcome();};
    listen(viewport,"pointerdown",startWorking,{capture:true});
    listen(viewport,"keydown",event=>{if(event.key!=="Tab")startWorking();},{capture:true});
    if(!lite()&&!practice&&!welcomeSeen()){
      const generation=editor.generation,blankDocument=editor.doc;
      void startupPreferences.then(({blankStart})=>{
        if(!blankStart||startedWorking||lifetime.signal.aborted||editor.generation!==generation||
          lite()||editor.doc!==blankDocument||reopening||desktopFileId||welcomeSeen())return;
        try{
          localStorage.setItem(welcomeSeenKey,"seen");
        }catch{/* The welcome can still be dismissed in this window. */}
        ui.onboarding.set("welcome");
      }).catch(()=>{});
    }
  }
  if(desktopFiles||ui.offline){
    let launching=false;
    ui.on("practice-start","click",async()=>{
      if(ui.offline){newBrowserBoard(true);return;}
      if(launching)return;
      launching=true;ui.patch("practice-start",{disabled:true});
      try{if(await createProjectWindow(true))dismissWelcome();}
      finally{launching=false;ui.patch("practice-start",{disabled:false});}
    });
    ui.on("practice-locate","click",()=>{
      if(!practice?.visible||textOverlay.active||lockControlsBusy())return;
      centerPracticeParent();enterMind(practiceParent);
    });
    ui.on("practice-dismiss","click",()=>{
      if(practice){practice.visible=false;syncMindPanel();}
      ui.onboarding.set(undefined);invalidate();canvas.focus({preventScroll:true});
    });
    ui.on("practice-hide-welcome","click",()=>{
      try{localStorage.setItem(welcomeHiddenKey,"1");}
      catch{showCanvasNotice(tr("已关闭提示。本机未能保存「不再显示」设置。"));}
      dismissWelcome();canvas.focus({preventScroll:true});
    });
    listen(window,"storage",event=>{
      if(event.key===welcomeHiddenKey&&event.newValue==="1")dismissWelcome();
    });
    ui.on("practice-new","click",async()=>{
      if(ui.offline){newBrowserBoard();return;}
      if(launching)return;
      launching=true;
      try{if(await createProjectWindow()&&practice){practice.visible=false;ui.onboarding.set(undefined);}}
      finally{launching=false;}
    });
  }
  return {startupPlacement,startupPreferences};
}
ui.on("project-new","click",()=>{
  if(nativeWorkspace)void createProjectWindow();else newBrowserBoard();
});
async function newBrowserBoard(withPractice=false){
  if(obsidian||reopening||saving||choosingDesktopFile||importsBusy()||storageRead==="checking"||
    !android&&!canReplace(tr("放弃当前未保存的修改，新建画板？")))return;
  if(android){
    if(textOverlay.active||!await keepAndroidBoard()||reopening||saving||textOverlay.active)return;
  }
  savedHint=undefined;
  if(withPractice){
    const guide=createBookSwapPractice();
    adopt({document:guide.document,assets:[],title:"换书日练习"},false);
    practice=guide;centerPracticeOnOpen=true;fit();updateChrome();
  }else adopt({document:emptyBoard(),assets:[]},false);
  if(android){recovery?.changed();recovery?.flush(true);}
  updateStatus();
}
const desktopSettings=required<HTMLDialogElement>("desktop-settings");
function readDesktopCloseMode(){
  try{closeMode=untitledClose(window.localStorage.getItem(DESKTOP_CLOSE_SETTING));}catch{/* Keep the current setting. */}
  ui.patch("close-to-local",{checked:closeMode==="local"});
  ui.patch("close-to-desktop",{checked:closeMode==="desktop"});ui.patch("close-choose-path",{checked:closeMode==="choose"});
  return closeMode;
}
function scheduleDesktopNaming(){
  if(closeMode==="desktop"&&(desktopChanged||desktopAutoNamed))desktopAutosave?.changed();
}
bindClosePreferences();
function bindClosePreferences(){
  for(const [id,value] of [["close-to-local","local"],["close-to-desktop","desktop"],["close-choose-path","choose"]] as const)ui.on(id,"change",event=>{
    if(!(event.target as HTMLInputElement).checked)return;
    closeMode=value;
    ui.patch("close-to-local",{checked:value==="local"});
    ui.patch("close-to-desktop",{checked:value==="desktop"});ui.patch("close-choose-path",{checked:value==="choose"});
    try{window.localStorage.setItem(DESKTOP_CLOSE_SETTING,value);}
    catch{ui.patch("desktop-settings-status",{hidden:false,caption:tr("此设置已应用于当前窗口。")});}
    scheduleDesktopNaming();
  });
  listen(window,"storage",event=>{if(desktopFiles&&event.key===DESKTOP_CLOSE_SETTING){readDesktopCloseMode();scheduleDesktopNaming();}});
}
function applyDesktopInterval(value:string|null){
  const ms=saveInterval(value);
  desktopAutosave?.setInterval(ms);
  ui.patch("desktop-save-interval",{value:String(ms/1000)});
}
bindLocalHistory();
function bindLocalHistory(){
  if(desktopFiles){
    bindCanvasSwitch(ui,lifetime.signal,"desktop-clear-protect",on=>{protectClearedBoard=on;});
    bindCanvasSwitch(ui,lifetime.signal,"desktop-zip-history",on=>{
      if(includeBoardHistory===on)return;
      includeBoardHistory=on;
      checkpointed=undefined;lastArchiveExport=undefined;
      if(desktopChanged)desktopAutosave?.changed();
    });
    ui.on("desktop-local-history","click",async()=>{
      const enabled=ui.control("desktop-local-history").read()["aria-checked"]!==true;
      ui.patch("desktop-local-history",{disabled:true});
      try{
        if(windows){syncDesktopProjectSettings({key:"versionHistory",value:enabled});await projectSettingsTask;}
        else{
          if(!versionLibrary)throw new Error(tr("无法访问应用历史，请检查本地存储权限和空间。"));
          if(enabled)await versionLibrary.list();
          setVersionsEnabled(enabled);
          ui.patch("desktop-local-history",{"aria-checked":enabled});
        }
      }catch(error){ui.desktopNoteMessage.set(String(error));}
      finally{ui.patch("desktop-local-history",{disabled:false});}
    });
    try{applyDesktopInterval(localStorage.getItem(DESKTOP_INTERVAL_SETTING));}catch{applyDesktopInterval(null);}
    ui.on("desktop-save-interval","change",event=>{
      const value=(event.target as HTMLSelectElement).value;
      applyDesktopInterval(value);
      try{localStorage.setItem(DESKTOP_INTERVAL_SETTING,value);}catch{showCanvasNotice(tr("此设置已应用于当前窗口。"));}
    });
    listen(window,"storage",event=>{if(event.key===DESKTOP_INTERVAL_SETTING)applyDesktopInterval(event.newValue);});
  }
}
function desktopLoginHint(p:DesktopProjectPreferences){
  if(p.loginError)return mac?tr("登录项不可用。请将完整的应用移入「应用程序」后重试。"):p.loginError;
  if(!p.prewarm)return tr("需先开启后台预热。关闭后台预热时会一并取消开机预热。");
  if(!mac)return p.startAtLogin?
    tr("已登记登录启动项。若未生效，请在 Windows「设置 → 应用 → 启动」中检查。"):
    tr("登录 Windows 后只在托盘准备空画板，不弹出窗口或打开工程。");
  if(p.loginApproval)return tr("已登记，需在「系统设置 → 通用 → 登录项与扩展」中允许。");
  if(p.loginMoved)return tr("应用位置已更改，请关闭后重新开启登录预热。");
  return p.startAtLogin?
    tr("已设置登录预热。可在「系统设置 → 通用 → 登录项与扩展」中检查权限。"):
    tr("登录 Mac 时只在后台准备空画板，不打开工程或显示窗口。");
}
let projectSettingsTask=Promise.resolve();
let customRecovery=false,recoveryDirectory:string|undefined;
function applyDesktopRecoveryPreferences(preferences:DesktopProjectPreferences,location?:"choose"|"default"){
  const changed=recoveryDirectory!==undefined&&preferences.recoveryDirectory!==recoveryDirectory;
  customRecovery=!!preferences.customRecovery;
  recoveryDirectory=preferences.recoveryDirectory;
  const label=customRecovery?"":tr("应用数据目录（默认）");
  ui.patch("desktop-recovery-path",{caption:[label,recoveryDirectory].filter(Boolean).join(" · "),title:recoveryDirectory});
  ui.patch("desktop-recovery-default",{disabled:!customRecovery});
  if(location||changed)ui.patch("desktop-recovery-status",{hidden:!changed,caption:tr("自动保存位置已更新")});
  if(changed&&(desktopSettings.open||desktopFileCenter?.open))void refreshDesktopDrafts();
}
function applyDesktopStartupPreferences(preferences:DesktopProjectPreferences){
  ui.patch("desktop-open-mode",{value:preferences.openMode});
  ui.patch("desktop-startup",{value:preferences.startup});
  ui.patch("desktop-local-history",{"aria-checked":windows?!!preferences.versionHistory:versionsEnabled()});
  setProjectWatch(preferences.watchExternalChanges!==false);
  ui.desktopRecent.set(preferences.recentProjects??[]);
  const resident=preferences.prewarm===true,registered=preferences.startAtLogin===true;
  ui.patch("desktop-prewarm",{"aria-checked":resident,disabled:false});
  ui.patch("desktop-prewarm-hint",{caption:!resident?
    tr("关闭最后一个窗口后准备空画板，加快下次打开。会占用内存。"):
    mac?tr("关窗后点程序坞图标可重新打开，按 ⌘Q 完全退出。"):
    preferences.trayActive?tr("托盘图标已启用。关窗后继续预热，右击可退出。找不到时请展开隐藏图标。"):
    tr("托盘图标未就绪。若持续无法显示，请关闭后重新开启预热。")});
  ui.patch("desktop-start-login",{"aria-checked":registered,disabled:!resident||!!preferences.loginError});
  ui.patch("desktop-login-hint",{caption:desktopLoginHint(preferences)});
}
function applyDesktopFilePreferences(preferences:DesktopProjectPreferences,target:string|undefined){
  const installed=preferences.fileDisplayInstalled;
  if(!mac)for(const icon of ["face","branch","tag"])ui.patch("file-icon-"+icon,{
    checked:preferences.fileIcon===icon,disabled:!installed});
  const enabled=installed&&preferences.thumbnails;
  if(thumbnails!==enabled){
    thumbnails=enabled;
    checkpointed=undefined;
    refreshThumbnail=Boolean(desktopFileId&&!desktopEncrypted);
    // Only a deliberate toggle in this window can refresh a clean file.
    // Loading preferences or opening an old board must not rewrite it.
    if(refreshThumbnail&&target===desktopFileId&&!desktopDiskState&&!reopening)desktopEdited();
    else if(desktopFileId&&desktopChanged)desktopAutosave?.changed();
  }
  ui.patch("file-thumbnails",{"aria-checked":thumbnails,disabled:!installed});
  ui.patch("file-display-hint",{caption:mac?
    tr("保存时嵌入预览，可在访达中按空格键快速查看。加密画板不含预览。"):installed?
    tr("保存时嵌入画板预览，小图标沿用上方样式。"):tr("请在 Windows 安装版中更改文件显示方式。")});
}
function syncDesktopProjectSettings(change?:DesktopPreferenceChange,initial?:ReturnType<typeof desktopProjectPreferences>,
    location?:"choose"|"default"){
  const target=change?.key==="thumbnails"?desktopFileId:undefined;
  projectSettingsTask=projectSettingsTask.then(async()=>{
    if(lifetime.signal.aborted)return;
    try{
      if(location){
        ui.patch("desktop-recovery-choose",{disabled:true});
        ui.patch("desktop-recovery-default",{disabled:true});
        ui.patch("desktop-recovery-status",{hidden:false,caption:tr("正在检查自动保存位置…")});
      }
      const preferences=await (initial??desktopProjectPreferences(change,location));
      if(lifetime.signal.aborted)return;
      applyDesktopRecoveryPreferences(preferences,location);
      applyDesktopStartupPreferences(preferences);
      applyDesktopFilePreferences(preferences,target);
      if(change)ui.patch("file-display-error",{hidden:true});
    }catch(error){
      if(location){
        ui.patch("desktop-recovery-status",{hidden:false,caption:tr("无法更改自动保存位置 · ")+String(error)});
        return;
      }
      if(change?.key==="prewarm"||change?.key==="startAtLogin"){
        ui.patch("desktop-prewarm",{disabled:false});
        ui.patch("desktop-start-login",{disabled:ui.control("desktop-prewarm").read()["aria-checked"]!==true});
        syncDesktopProjectSettings();
      }
      if(change?.key==="watchExternalChanges")ui.patch("desktop-watch-external",{disabled:false});
      if(change?.key==="fileIcon"||change?.key==="thumbnails"){
        ui.patch("file-display-error",{hidden:false,caption:tr("无法更改文件显示方式 · ")+String(error)});
        syncDesktopProjectSettings();
        return;
      }
      if(!lifetime.signal.aborted&&!ui.desktopRecent.read())ui.desktopRecent.set([]);
      const reason=mac&&String(error)==="loginChangeFailed"?tr("请检查「系统设置 → 通用 → 登录项与扩展」中的权限。"):
        mac&&String(error)==="请先开启后台预热。"?tr("需先开启后台预热。关闭后台预热时会一并取消开机预热。"):String(error);
      if(desktopSettings.open&&!lifetime.signal.aborted)ui.patch("desktop-settings-status",{
        hidden:false,caption:(change?tr("无法保存设置 · "):tr("无法读取设置 · "))+reason});
    }finally{
      if(location&&!lifetime.signal.aborted){
        ui.patch("desktop-recovery-choose",{disabled:false});
        ui.patch("desktop-recovery-default",{disabled:!customRecovery});
      }
    }
  });
}
bindDesktopSettings();
function bindDesktopSettings(){
  if(desktopFiles){
    ui.on("desktop-recovery-choose","click",()=>syncDesktopProjectSettings(undefined,undefined,"choose"));
    ui.on("desktop-recovery-default","click",()=>syncDesktopProjectSettings(undefined,undefined,"default"));
    for(const field of restoreFields){
      const sync=()=>ui.patch(field,{value:preference(field)});
      sync();
      ui.on(field,"change",event=>{setPreference(field,(event.target as HTMLSelectElement).value);sync();});
      listen(window,"storage",sync);
    }
    listen(window,"focus",checkDesktopDisplay);
    if(mac)listen(window,"focus",()=>{if(desktopSettings.open)syncDesktopProjectSettings();});
    ui.on("desktop-open-mode","change",event=>{
      const value=(event.target as HTMLSelectElement).value;
      if(value==="newWindow"||value==="reuseWindow")syncDesktopProjectSettings({key:"openMode",value});
    });
    ui.on("desktop-startup","change",event=>{
      const value=(event.target as HTMLSelectElement).value;
      if(value==="blank"||value==="lastProject")syncDesktopProjectSettings({key:"startup",value});
    });
    for(const value of ["face","branch","tag"] as const)ui.on("file-icon-"+value,"change",event=>{
      if((event.target as HTMLInputElement).checked)syncDesktopProjectSettings({key:"fileIcon",value});
    });
    for(const [id,key] of [["desktop-prewarm","prewarm"],["desktop-start-login","startAtLogin"],["desktop-watch-external","watchExternalChanges"]] as const)ui.on(id,"click",()=>{
      const enabled=ui.control(id).read()["aria-checked"]===true;
      ui.patch(id,{disabled:true});
      if(key==="prewarm"||key==="startAtLogin"){
        ui.patch("desktop-start-login",{disabled:true});
        ui.patch("desktop-prewarm",{disabled:true});
        ui.patch("desktop-settings-status",{hidden:true});
      }
      syncDesktopProjectSettings({key,value:!enabled});
    });
    ui.on("file-thumbnails","click",()=>syncDesktopProjectSettings({key:"thumbnails",value:!thumbnails}));
    listen(window,"mgcanvas-project-settings-changed",()=>syncDesktopProjectSettings());
    ui.refreshSettings=resource=>{
      if(resource==="project")syncDesktopProjectSettings();
      else void refreshDesktopDrafts();
    };
    syncDesktopProjectSettings(undefined,startupPreferences);
  }
}
let desktopListSerial=0;
const notePreviews=new Map<string,{title:string;thumbnail?:string}>();
async function temporaryNoteThumbnail(project:OpenProjectPackage,visible:()=>boolean){
  const images=new Map<Id,Parameters<typeof releaseBitmap>[0]>();
  try{
    for(const {meta,bytes} of project.assets){
      if(!visible())return;
      if(!isImageAsset(meta))continue;
      try{
        const image=await decodeBrowserImage(bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight},
          {signal:lifetime.signal,pixelLimit:256*256});
        images.set(meta.id,image.handle);
      }catch{/* Keep the title and the rest of the board visible. */}
      if(images.size>=6)break;
    }
    if(visible())return renderBoardThumbnail(project.document,new Set(),id=>images.get(id));
  }finally{
    for(const image of images.values())releaseBitmap(image);
  }
}
async function refreshDesktopDrafts(){
  const serial=++desktopListSerial;
  const valid=()=>serial===desktopListSerial&&!lifetime.signal.aborted;
  try{
    const [drafts,trash]=await Promise.all([listDesktopDrafts(),listTrashedNotes().catch(()=>[])]);
    if(!valid())return;
    const key=(draft:typeof drafts[number])=>[draft.id,draft.modified,draft.size].join("/");
    const live=new Set(drafts.map(key));
    for(const id of notePreviews.keys())if(!live.has(id))notePreviews.delete(id);
    const rows=[...drafts,...trash.filter(row=>row.deleted)].map(draft=>({
      ...draft,...!draft.deleted&&notePreviews.get(key(draft)),restore:()=>void restoreDesktopDraft(draft.id),
      move:async()=>{
        try{
          await moveDesktopNote(draft);
          ui.desktopNoteMessage.set(draft.deleted?tr("已移回临时笔记"):tr("已移入回收站，30 天内可恢复"));
          await refreshDesktopDrafts();
        }catch(error){ui.desktopNoteMessage.set(String(error));}
      }
    }));
    ui.desktopDrafts.set(rows);
    ui.patch("desktop-drafts-open",{hidden:!rows.length});
    // Previews exist only in the open workbench. Never persist unencrypted
    // preview data, send a password, or change the active note to build one.
    const visible=()=>valid()&&!!(desktopFileCenter?.open||desktopSettings.open);
    for(const draft of drafts){
      if(!visible())break;
      const id=key(draft);
      if(notePreviews.has(id))continue;
      try{
        const source=await readDesktopDraft(draft.id);
        if(!valid())break;
        const project=await readProjectForOpen(await source.read(),lifetime.signal);
        if(!valid())break;
        const value=isRecord(source.draft)&&typeof source.draft.value==="string"?source.draft.value:undefined;
        const title=noteName(project.document,value);
        const thumbnail=await temporaryNoteThumbnail(project,visible);
        if(!visible())break;
        if(notePreviews.size<32)notePreviews.set(id,{title,thumbnail});
        ui.desktopDrafts.set(ui.desktopDrafts.read()?.map(row=>row.id===draft.id&&!row.deleted?{...row,title,thumbnail}:row));
      }catch{/* Locked or damaged records remain available for explicit recovery. */}
    }
  }catch(error){
    if(valid()){
      ui.desktopDrafts.set([]);
      ui.desktopNoteMessage.set(tr("无法读取恢复文件 · ")+String(error));
    }
  }
}
for(const [id,cleanup] of [["desktop-migrate-history",false],["desktop-clean-history",true]] as const)ui.on(id,"click",async()=>{
  if(!desktopFileId){ui.desktopNoteMessage.set(tr("请先打开原工程。"));return;}
  try{
    const fileId=desktopFileId;
    if(cleanup&&await chooseDialog(required<HTMLDialogElement>("desktop-history-cleanup"),lifetime.signal)!=="clean")return;
    if(fileId!==desktopFileId)return;
    const count=await migrateDesktopHistory(fileId,cleanup);
    ui.desktopNoteMessage.set((cleanup?tr("已清理的重复备份数量 · "):tr("已导入的旧版备份数量 · "))+count);
  }catch(error){ui.desktopNoteMessage.set(String(error));}
});
function openDesktopSettings(page:"appearance"|"save"="appearance"){
  if(webJoin)return;
  if(desktopSettings.open||closingDesktop||reopening)return;
  textOverlay.finishOutside(null);if(textOverlay.active)return;
  if(desktopFiles)readDesktopCloseMode();
  ui.patch("desktop-settings-status",{hidden:true});
  present(()=>{
    if(android)ui.androidMenuPage.set("tablet-settings");
    ui.settingsPage.set(page);
  });
  desktopSettings.showModal();
}
if(android)listen(desktopSettings,"close",()=>{
  if(ui.androidMenuPage.read()==="tablet-settings"&&!desktopSettings.open)ui.androidMenuPage.set("menu");
});
listen(desktopSettings,"click",event=>{
  if(event.target!==desktopSettings)return;
  const bounds=desktopSettings.getBoundingClientRect();
  if(event.clientX<bounds.left||event.clientX>=bounds.right||event.clientY<bounds.top||event.clientY>=bounds.bottom)desktopSettings.close();
});
let openPhoneSettings:(()=>void)|undefined;
function openSettings(){
  if(webJoin)return;
  if(closingDesktop||reopening||root.querySelector("dialog[open]")||textOverlay.inComposition||hasContact())return;
  if(ui.compactSettings.read()){ui.compactSettings.set(undefined);return;}
  textOverlay.finishOutside(null);
  if(textOverlay.active)return;
  dismissArrange();formatBar.close();
  if(creationOpen())setCreationTools(false);
  for(const disclosure of root.querySelectorAll<HTMLDetailsElement>(".header-disclosure[open]"))disclosure.open=false;
  if(!lite()){
    if(ui.phone.read())openPhoneSettings?.();
    else openDesktopSettings();
    return;
  }
  const id=embedding?.embedded?"embed-edit":ui.phone.read()?"phone-menu-open":windows?"desktop-more":"desktop-settings-open";
  ui.compactSettings.set(required(id));
}
function workspaceModeBlocked(){
  return hasContact()||importsBusy()||closingDesktop||reopening||textOverlay.inComposition||composingLayerSearch||layoutController?.editing()||
    root.querySelector("dialog[open]")||flow.working||paths.mode==="draw"&&paths.points.length||activeNote()||dayEditor.active;
}
function switchWorkspaceMode(){
  if(webJoin)return;
  if(workspaceModeBlocked()){
    clipboardStatus(tr("请先完成当前操作"),true);return;
  }
  textOverlay.finishOutside(null);
  if(textOverlay.active)return;
  if(outlineEditor.active)outlineEditor.close();
  if(outlineEditor.active)return;
  applyWorkspaceMode(lite()?"pro":"lite");
}
function applyWorkspaceMode(next:"lite"|"pro"){
  dismissWelcome();dismissArrange(false);formatBar.close();
  if(creationOpen())setCreationTools(false);
  for(const popover of root.querySelectorAll<HTMLElement>(openPopover))hidePopup(popover);
  if(next==="lite"){
    if(paths.mode){paths.cancel();refreshPath();}
    if(tableTool||sectionArmed||cardArmed==="markdown"||cardArmed==="calculator")armText(false);
    if(panel)dismissCanvasPanel();
    taskLinks.cancel();
  }
  present(()=>{
    ui.compactSettings.set(undefined);
    ui.settingsPage.set(undefined);
    ui.mode.set(next);
  });
  ui.patch("project-new",{hidden:bridgePage||!!portable});
  syncFormatBarMode();
  layoutController?.refreshMode();
  if(!lite()&&componentDock.pinned&&!panelUI&&!componentDrawer)openInteractions(false,"restore");
  if(obsidian)obsidian.rememberMode(next);
  else if(!webJoin&&!rememberMode(next))clipboardStatus(tr("此设置已应用于当前窗口。"),true);
  updateSelectionControls();syncMindPanel();updateChrome();size();invalidate();
  if(!webJoin)canvas.focus({preventScroll:true});
}
bindSharedPreferences();
function bindSharedPreferences(){
  if(!__DESKTOP_SHARING__||!webJoin&&!desktopFiles&&!android)return;
  const prefs=ui.preferences;
  for(const state of [ui.mode,ui.shortcuts,ui.inkPressure,ui.latex,ui.canvasSurface,ui.dockPreferences])
    cleanups.push(state.subscribe(prefs.changed));
  cleanups.push(subscribeDefaultFont(prefs.changed),subscribeLanguage(prefs.changed));
  prefs.bind("language",language,value=>{
    if(value!=="en"&&value!=="zh-CN")return;
    document.documentElement.lang=value;
    applyLanguage(value);
  });
  prefs.bind("theme",()=>interfaceTheme,value=>{themePreference=parseTheme(value);updateTheme();});
  prefs.bind("mode",ui.mode.read,value=>{
    if((value==="lite"||value==="pro")&&value!==ui.mode.read())applyWorkspaceMode(value);
  });
  prefs.bind("shortcuts",()=>shortcuts().serialize(),raw=>ui.shortcuts.set(new Shortcuts("web",shortcuts().apple,raw)));
  prefs.bind("pressure",()=>JSON.stringify(ui.inkPressure.read()),raw=>ui.inkPressure.set(parsePressureSettings(raw)));
  prefs.bind("latex",()=>JSON.stringify(ui.latex.read()),raw=>ui.latex.set(parseLatexSettings(raw)));
  prefs.bind("font",defaultFont,applySharedFont);
  prefs.bind("wheel",()=>wheelPrefs.mode,value=>{wheelPrefs.apply(value);ui.patch("wheel-mode",{value:wheelPrefs.mode});});
  prefs.bind("frame",()=>frameDebug?debugRate:"off",value=>{
    debugRate=frameRate(value);
    if(!!frameDebug!==(value!=="off"))setFrameDebug(value!=="off");
    else setDebugRate(debugRate);
  });
  prefs.bind("surface",()=>JSON.stringify(surfaceState?.settings),raw=>sharedSurface?.settings(raw));
  let tile:HTMLCanvasElement|undefined,encoded="";
  prefs.bind("texture",()=>{
    const current=surfaceState?.settings.texture==="image"?surfaceState.image?.tile:undefined;
    if(current!==tile){tile=current;encoded=tile?.toDataURL("image/png")??"";}
    return encoded;
  },raw=>sharedSurface?.texture(raw));
  if(!ui.desktop)prefs.bind("dock",()=>{
    const {layouts,...active}=ui.dockPreferences.read();
    return JSON.stringify(active);
  },raw=>ui.dockPreferences.set(parseDockPreferences(raw)));
}
ui.on("desktop-settings-open","click",openSettings);
ui.on("quick-open","click",openSettings);
ui.on("switch-workspace-mode","click",switchWorkspaceMode);
ui.on("desktop-drafts-open","click",()=>openDesktopSettings("save"));
ui.on("desktop-legacy-open","click",()=>void openLegacyDesktop());
async function writeProtectedProject(archive:Blob,mode:"create"|"copy"|"change",emptyBoard:boolean,prepared?:string){
  const fileId=desktopFileId;
  const result=await requestPassword(mode,mode==="create"?"":currentBoardTitle(),lifetime.signal,async credentials=>{
    if(lifetime.signal.aborted||fileId!==desktopFileId)throw new Error(tr("请先完成当前编辑或文件操作。"));
    if(mode==="change")checkpointed=undefined;
    return saveDesktopProject(archive,fileId,tr("加密画板"),mode==="change"?"current":"choose",{...credentials,emptyBoard,prepared});
  });
  return result??null;
}

function protectionBlocked(){
  return !desktopFiles||saving||securityBusy||reopening||importsBusy()||choosingDesktopFile||closingDesktop||textOverlay.active||activeDraft();
}
async function protectCurrentBoard(mode:"create"|"copy"|"change"){
  if(protectionBlocked()){
    showCanvasNotice(tr("请先完成当前编辑或文件操作。"));return false;
  }
  const {generation}=editor;
  boardFind?.cancel(false);boardFind?.dismiss();
  securityBusy=true;
  const workspace=required("workspace");
  workspace.inert=true;
  try{
    await desktopAutosave?.waitForWrite();
    if(mode==="change"&&(desktopChanged||desktopDiskState)&&!await saveToProjectFile("current"))return false;
    if(lifetime.signal.aborted||generation!==editor.generation)return false;
    const {doc,history:{revision}}=editor;
    const choose=mode!=="change"&&hasReferences(doc);
    if(choose&&!window.confirm(tr("外部文件不受画板密码保护。")))return false;
    const dest=choose?await externalFiles.prepare(tr("加密画板"),false,true):undefined;
    if(choose&&!dest)return false;
    const archive=await projectDownload(projectSnapshot(dest?.path),vault,projectMetadata(projectNames),"archive",lifetime.signal,undefined,choose?undefined:archiveParent());
    if(lifetime.signal.aborted||doc!==editor.doc)return false;
    const saved=await writeProtectedProject(archive,mode,!doc.order.length,dest?.id);
    if(!saved||lifetime.signal.aborted||generation!==editor.generation)return false;
    desktopDraftId=allocateId("draft");
    acceptDesktopSave(saved,generation,revision,"choose",saved.fileName,undefined,archive);
    if(!desktopChanged)desktopAutosave?.reset();
    showCanvasNotice(mode==="change"?tr("密码已修改"):tr("已保存加密画板"));
    return true;
  }catch(error){showCanvasNotice(tr("保存失败 · ")+String(error));return false;}
  finally{workspace.inert=false;securityBusy=false;desktopAutosave?.schedule();updateStatus();}
}

if(desktopFiles)ui.on("board-security","click",async()=>{
  if(securityBusy||saving||reopening||closingDesktop||choosingDesktopFile)return;
  const action=await securityMenu(desktopEncrypted,lifetime.signal);
  if(!action||lifetime.signal.aborted)return;
  if(action==="new"){await newDesktopProject(false,true);return;}
  if(action==="lock"){await requestDesktopClose(false,true);return;}
  if(action==="plain"){await exportProjectFile("archive",true);return;}
  await protectCurrentBoard(action);
});
ui.on("desktop-save-as","click",()=>{
  if(portable)void save();
  else if(ui.offline||android)void exportProjectFile("archive");
  else if(desktopFiles)void saveToProjectFile("choose");
});
ui.on("desktop-rename","keydown",()=>canvas.focus({preventScroll:true}));
ui.on("desktop-rename","blur",event=>{
  if(!desktopFiles&&!ui.offline||closingDesktop||reopening||!(event.target instanceof HTMLInputElement))return;
  const name=desktopFileStem(event.target.value);
  if(!name){
    showCanvasNotice(mac?tr("请输入有效的文件名，最多 110 个字符。"):tr("请输入有效的 Windows 文件名，最多 110 个字符。"));
    updateStatus();return;
  }
  if(name===ui.control("desktop-rename").read().caption)return;
  if(ui.offline){
    projectNames={...projectNames,title:name,fileName:name+".mgcanvas"};
    updateProjectHeading();recovery?.changed();updateStatus();
  }else void saveToProjectFile({rename:name});
});
function desktopProjectPickerBlocked(){
  return !desktopFiles||choosingDesktopFile||reopening||saving||importsBusy()||closingDesktop;
}
async function chooseDesktopProject(mode:boolean|"markdown"=false,recent?:string,pending=false){
  const copy=mode!==false;
  if(desktopProjectPickerBlocked())return;
  choosingDesktopFile=true;
  try{
    if(mac){
      const source=await openMacProject({copy,recent,pending,markdownOnly:mode==="markdown"});
      if(!source||source==="invitation")return source;
      try{
        if(lifetime.signal.aborted)return;
        if(copy||!/[.]mgcanvas$/i.test(source.fileName)){
          if(source.unlock){
            const unlock=source.unlock;
            const entry=await requestPassword("unlock",source.fileName,lifetime.signal,({password})=>unlock(password));
            if(entry)await importProject(entry.fileName,entry.read??(()=>undefined),{encrypted:true,recovery:entry.recovery});
            return;
          }
          if(!source.read)return;
          const file=new File([await source.read()],source.fileName);
          if(lifetime.signal.aborted)return;
          if(markdownFile(file))await importMarkdown(suppliedFiles([file]),markdownOrigin(),source.readMarkdownFiles);
          else if(mode!=="markdown")await openProjectFile(file);
        }else{
          const result=await openDesktopProject(source);
          reportMacOpen(source,result);
        }
      }finally{await source.release().catch(()=>{});}
      return;
    }
    const result=await openDesktopFile(copy,recent);
    if(!result.ok&&result.code!=="CANCELLED")savedHint=tr("打开失败 · ")+(result.message??tr("无法打开工程。"));
    if(!copy||!result.ok||typeof result.fileName!=="string")return;
    if(typeof result.protectedImport==="string"){
      await importProtectedCopy(result.fileName,result.protectedImport);
    }else if(typeof result.encoded==="string"){
      if(/\.(md|markdown)$/i.test(result.fileName))receiveProjectFile(new File([result.encoded],result.fileName));
      else await importProject(result.fileName,()=>result.encoded as string);
    }
  }catch(error){
    savedHint=tr("打开失败 · ")+String(error);
    if(mac)showCanvasNotice(savedHint);
  }finally{choosingDesktopFile=false;updateStatus();}
}
function reportMacOpen(source:DesktopOpen&{openError?:string},result:Awaited<ReturnType<typeof openDesktopProject>>){
  if(!result.ok&&result.code!=="CANCELLED"&&!source.restoreLast){
    savedHint=tr("打开失败 · ")+(result.message??tr("无法打开工程。"));
    showCanvasNotice(savedHint);
  }else if(source.openError)showCanvasNotice(tr("打开失败 · ")+source.openError);
}
bindWindowLifecycle();
function bindWindowLifecycle(){
  ui.on("desktop-open","click",()=>void chooseDesktopProject());
  if(desktopFiles)listen(window,"mgcanvas-close-request",()=>void requestDesktopClose());
  if(desktopFiles){
    listen(window,"mgcanvas-quit-request",async()=>{
      // An application quit advances to the next window only after this one closes.
      if(!await requestDesktopClose(true)&&!lifetime.signal.aborted)await cancelDesktopQuit();
    });
  }
  if(windows){
    listen(window,"mgcanvas-session-ending",async()=>{
      if(reopening||closingDesktop||desktopSaveTask)return;
      void rememberDesktop(currentView());
      checkpointClocks();
      if(!desktopChanged&&!hasPendingDesktopView())return;
      if(desktopFileId&&!desktopDiskState&&!choosingDesktopFile&&await saveToProjectFile("current",{reason:"shutdown"}))return;
      if(!reopening&&!closingDesktop&&!desktopSaveTask)await desktopAutosave!.flush();
    });
  }
}
// Installation is a two-phase close. Hold each successfully saved editor until
// every other editor has also confirmed, including owners of desktop pins.
let updateHold:{token:string;generation:symbol;revision:number;controller:AbortController}|undefined;
let cancelledUpdate="";
function releaseUpdate(token:string){
  cancelledUpdate=token;
  if(updateHold?.token!==token)return;
  updateHold.controller.abort();
  updateHold=undefined;closingDesktop=false;
  required("workspace").inert=false;
  desktopAutosave?.schedule();updateStatus();
}
function updateReady(){
  return !lifetime.signal.aborted&&!choosingDesktopFile&&!desktopDiskState&&!securityBusy&&
    !ui.shareButton.read().active&&!canvasBlockers().length&&!activeDraft()&&!pins?.hasDraft()&&!timers?.advancing()&&
    !root.querySelector("dialog[open]")&&!required("workspace").inert;
}
const updateDirty=()=>desktopChanged||hasUnsavedDesktopContent();
function confirmUpdateHold(token:string){
  return updateHold?.token===token&&updateHold.generation===editor.generation&&
    updateHold.revision===editor.history.revision&&!desktopAutosave?.pending&&!desktopAutosave?.writing&&
    !desktopDiskState&&!desktopSaveError&&!desktopSaveTask&&!ui.shareButton.read().active&&!reopening&&!activeDraft()&&
    !pins?.hasDraft()&&(!updateDirty()||localNote());
}
async function prepareForUpdate(token:string,confirm:boolean,save:boolean):Promise<boolean>{
  if(!desktopFiles||cancelledUpdate===token||lifetime.signal.aborted)return false;
  if(confirm)return confirmUpdateHold(token);
  if(updateHold||!updateReady()||desktopCloseBlocked(true)||!save&&updateDirty())return false;
  const hold=updateHold={token,generation:editor.generation,revision:editor.history.revision,controller:new AbortController()};
  const signal=abortOnEither(hold.controller.signal,lifetime.signal);
  closingDesktop=true;
  required("workspace").inert=true;
  let saved=false;
  try{
    await projectSettingsTask;
    await desktopAutosave!.waitForWrite();
    if(signal.aborted||desktopDiskState||desktopSaveError||desktopSaveTask)return false;
    checkpointClocks();
    readDesktopCloseMode();
    if(localNote()){
      if(!await desktopAutosave!.flush())return false;
    }else if(updateDirty()||hasPendingDesktopView()){
      const choose=!desktopFileId&&(chooseFirstPath||closeMode==="choose");
      if(!await saveToProjectFile(choose?"choose":undefined,{closeSignal:signal}))return false;
    }
    if(signal.aborted||!confirmUpdateHold(token))return false;
    await rememberDesktop(currentView());
    saved=!signal.aborted&&confirmUpdateHold(token);
    return saved;
  }finally{if(!saved)releaseUpdate(token);}
}
// These platforms open a system installer and leave the editor running.
// Keep input blocked only through the handoff, even when permission is denied.
async function prepareMacUpdate(save:boolean){
  const token=allocateId("update");
  if(!await prepareForUpdate(token,false,save))return;
  if(await prepareForUpdate(token,true,save))return ()=>releaseUpdate(token);
  releaseUpdate(token);
}
async function prepareAndroidUpdate(save:boolean){
  if(!updateReady()||androidSaveBlocked()||keepingBoard||!save&&editor.dirty)return;
  const {generation,history:{revision}}=editor;
  workspaceRoot.inert=true;
  saving++;
  const release=()=>{
    workspaceRoot.inert=false;
    saving--;
    if(!lifetime.signal.aborted)updateStatus();
  };
  let saved=false;
  try{
    // Wait for provider writes and commit an independent, reopenable app copy.
    // The background recovery journal alone can still have a write in flight.
    if(!await keepAndroidBoard(save)||lifetime.signal.aborted||generation!==editor.generation||
      revision!==editor.history.revision||ui.shareButton.read().active||activeDraft()||saving!==1||
      root.querySelector("dialog[open]")||canvasBlockers().some(reason=>reason!=="SAVING"))return;
    editor.markSaved(generation,revision);
    recovery?.flush(true);
    if(savedHint===tr("应用内保存失败，请检查可用空间或导出工程。")){
      if(temporaryNotice===savedHint)temporaryNotice=undefined;
      savedHint=undefined;
    }
    saved=true;
    return release;
  }finally{if(!saved)release();}
}
function desktopCloseBlocked(quitting:boolean){
  if(closingDesktop||securityBusy||clearDialogActive)return true;
  if(reopening||importing||choosingDesktopFile){
    if(quitting)return true;
    pictureImports.cancel();largeImports.cancel();pictureBackpressure=false;
    desktopClosePending=true;return true;
  }
  return false;
}
function finishCanvasForClose(){
  pictureImports.cancel();largeImports.cancel();pictureBackpressure=false;
  textOverlay.finishOutside(null);
  if(textOverlay.active){savedHint=tr("请先完成正在输入的文字。");return false;}
  applyInkActions(ink.interrupt(true));
  flow.cancel();mind.cancelPointer();editor.resetPointers();
  if(paths.mode==="draw"&&!paths.pointer&&paths.points.length>=(paths.polygon?3:2))endPath(false);else paths.cancel();
  return true;
}
async function requestDesktopClose(quitting=false,locking=false){
  if(desktopCloseBlocked(quitting))return;
  // A temporary editor owns the very same live board. Closing this view
  // restores its desktop placement without starting a document close.
  if(!quitting&&!locking){
    if(embedding?.changing)return;
    if(embedding?.editing){
      desktopFileCenter?.close();
      if(desktopSettings.open)desktopSettings.close();
      return embedding.returnToDesktop();
    }
  }
  closingDesktop=true;
  deletedProjectDialog?.close("cancel");
  const workspace=required("workspace");
  try{
    desktopFileCenter?.close();
    if(!dayEditor.finish())return;
    if(elementNoteDirty()&&await chooseDialog(required<HTMLDialogElement>("desktop-close-note"),lifetime.signal)!=="discard")return;
    activeNote()?.finish("cancel",false);
    if(notesDialog.open)notesDialog.close();
    if(timelineDialog.open&&
      await chooseDialog(required<HTMLDialogElement>("desktop-close-timeline"),lifetime.signal)!=="discard")return;
    if(!chartEditor.finish())return;
    if(root.querySelector('.gantt-task[data-dirty="true"]')&&
      await chooseDialog(required<HTMLDialogElement>("desktop-close-gantt"),lifetime.signal)!=="discard")return;
    if(lifetime.signal.aborted)return;
    if(!finishCanvasForClose())return;
    desktopSettings.close();workspace.inert=true;
    if(locking)workspace.classList.add("securing-board");
    return await saveAndCloseDesktop(quitting,locking);
  }catch(error){savedHint=tr("无法关闭窗口 · ")+String(error);}
  finally{closingDesktop=false;workspace.classList.remove("securing-board");workspace.inert=false;desktopAutosave?.schedule();updateStatus();}
}
async function saveAndCloseDesktop(quitting:boolean,locking:boolean){
  const askSlow=(signal:AbortSignal)=>chooseDialog(required<HTMLDialogElement>("desktop-close-wait"),abortOnEither(signal,lifetime.signal));
  let keepNote=false;
  const result=await prepareDesktopClose(async signal=>{
    const pending=desktopSaveTask;
    await projectSettingsTask;
    if(pending&&!await pending)return desktopSaveError?"failed":"cancel";
    await desktopAutosave!.waitForWrite();
    if(signal.aborted||lifetime.signal.aborted)return "cancel";
    checkpointClocks();
    readDesktopCloseMode();
    if(localNote()){
      if(!await desktopAutosave!.flush())return "failed";
      keepNote=true;
      return "ready";
    }
    if(hasPendingDesktopView()||desktopChanged&&(desktopFileId||desktopImported||editor.history.revision>0)){
      if(!desktopFileId&&(chooseFirstPath||readDesktopCloseMode()==="choose"))return "choose";
      if(desktopDiskState||desktopChanged&&desktopSaveError)return "failed";
      const guarded=protectingEmpty();
      return await saveToProjectFile(undefined,{closeSignal:signal})?"ready":guarded&&!desktopSaveError?"cancel":"failed";
    }
    if(desktopDiskState==="deleted")return "ready";
    return await desktopAutosave!.flush()?"ready":"failed";
  },askSlow,()=>clearDialogActive);
  if(result==="cancel"||lifetime.signal.aborted)return;
  if(locking&&result!=="ready"){showCanvasNotice(tr("未能锁定画板，请先保存修改。"));return;}
  let keepDraft=keepNote||result==="force";
  if(result==="choose"||result==="failed"){
    const dialog=required<HTMLDialogElement>(result==="choose"?"desktop-close-unsaved":"desktop-close-failed");
    const choice=await chooseDialog(dialog,lifetime.signal);
    if(choice==="save"){
      const saved=await prepareDesktopClose(async signal=>await saveToProjectFile("choose",{closeSignal:signal})?"ready":"cancel",askSlow);
      if(saved==="cancel"||lifetime.signal.aborted)return;
      keepDraft=saved==="force";
    }else if(choice!=="discard")return;
  }
  // Forced close must not wait for another IPC behind the stalled save.
  if(desktopFiles&&!keepDraft)await rememberDesktop(currentView());
  if(!quitting&&!locking&&result==="ready"&&pins?.list().length){
    // Area pins retain a hidden owner. Give Tauri a top-level window to
    // hide so its normal window styles cannot overwrite an Explorer child.
    if(embedding?.embedded)await embedding.detachForHide();
    if(await pins.hide())return true;
  }
  await closeDesktopProject(keepDraft);
  desktopAutosave!.reset();
  return true;
}
const nativeProjectPicker=root.querySelector<HTMLDialogElement>("#native-project-picker");
ui.on("project-open","click",()=>{
  if(reopening)return;
  if(desktopFiles)void chooseDesktopProject(true);
  else if(nativeProjectPicker){if(!nativeProjectPicker.open)nativeProjectPicker.showModal();}
  else projectPicker.click();
});
ui.on("pick-native-project-file","click",()=>projectPicker.click());
ui.on("project-picker","change",()=>{
  const file=projectPicker.files?.[0];projectPicker.value="";
  if(file){nativeProjectPicker?.close();receiveProjectFile(file);}
});
function receiveProjectFile(file:File){
  if(markdownFile(file))void importMarkdown(suppliedFiles([file]),markdownOrigin());else void openProjectFile(file);
}
async function importProtectedCopy(name:string,data:string|Blob){
  if(!desktopFiles){showCanvasNotice(tr("请使用支持加密画板的桌面工作台打开。"));return;}
  const archive=await requestPassword("unlock",name,lifetime.signal,({password})=>unlockDesktopCopy(data,password));
  if(archive)await importProject(name,()=>archive,{encrypted:true});
}
async function openProjectFile(file:File){
  if(obsidian||bridgePage||reopening||desktopFiles&&(closingDesktop||Boolean(saving))||!desktopFiles&&!android&&!canReplace(tr("放弃当前编辑并打开这个项目？")))return;
  const prefix=new Uint8Array(await file.slice(0,8).arrayBuffer());
  if(isEncryptedProject(prefix)&&file.size<=MAX_PROJECT_CHARS+ENCRYPTED_OVERHEAD)return importProtectedCopy(file.name,file);
  if(file.size>MAX_PROJECT_CHARS){savedHint=tr("项目文件过大。");updateStatus();return;}
  await importProject(file.name,async()=>isProjectArchive(prefix)?file:
    new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));
}
async function openDesktopProject(source:DesktopOpen):Promise<CanvasToolPayload>{
  const blockers=projectOpenBlockers();
  if(textOverlay.inComposition)blockers.push("TEXT_EDITOR");
  if(blockers.length)return {ok:false,code:"BUSY",message:tr("请先结束当前编辑或文件操作。"),blockingReasons:blockers};
  // Only hidden windows may move before binding. Reusing a visible window
  // must leave its current project and position intact on failure or cancel.
  const placement=source.firstFrame&&source.placementKey
    ?{fileId:source.fileId,view:await restoreDesktop(true,source.placementKey)}:undefined;
  lifetime.signal.throwIfAborted();
  if(source.unlock){
    const unlock=source.unlock,prompt=new AbortController();
    boardFind?.cancel(false);boardFind?.dismiss();
    securityBusy=true;
    try{
      const pending=requestPassword("unlock",source.fileName,abortOnEither(lifetime.signal,prompt.signal),({password})=>unlock(password));
      if(source.firstFrame){present(updateEmptyHint);await showDesktopOpeningProject();}
      const entry=await pending;
      if(!entry)return {ok:false,code:"CANCELLED",message:tr("已取消打开项目。")};
      source=entry;
    }finally{
      prompt.abort();securityBusy=false;desktopAutosave?.schedule();
      if(source.unlock&&!lifetime.signal.aborted)updateEmptyHint();
    }
  }
  return importProject(source.fileName,source.read??(()=>source.encoded),{...source,placement});
}
async function restoreDesktopDraft(id:string,untouched?:()=>boolean){
  if(reopening||saving||closingDesktop)return;
  try{
    let recovery:DesktopRecovery,encrypted=false;
    try{recovery=await readDesktopDraft(id);}
    catch(error){
      if(untouched)return;
      if(String(error)!=="ENCRYPTED_DRAFT")throw error;
      const record=await requestPassword("unlock",tr("加密恢复草稿"),lifetime.signal,({password})=>readDesktopDraft(id,password));
      if(!record)return;
      recovery=record;encrypted=true;
    }
    if(untouched&&!untouched())return;
    dismissWelcome();
    desktopSettings.close();
    await importProject("未命名.mgcanvas",()=>undefined,{draftId:id,recovery,encrypted});
    ++desktopListSerial;
    if(!untouched)void refreshDesktopDrafts();
  }catch(error){
    const caption=tr("恢复失败 · ")+String(error);
    if(desktopSettings.open)ui.patch("desktop-settings-status",{hidden:false,caption});
    else{savedHint=caption;updateStatus();}
  }
}
async function openLegacyDesktop(){
  if(!desktopFiles||reopening||saving||closingDesktop)return;
  const generation=editor.generation,revision=editor.history.revision;
  const current=()=>!lifetime.signal.aborted&&generation===editor.generation&&revision===editor.history.revision;
  const legacy=prepareBrowserRecovery(window,window.location.pathname,()=>({doc:editor.doc,vault,camera:editor.camera}),()=>{},()=>false);
  const readCopies=new AbortController();
  const copies=openLocalBoardCopies(window,abortOnEither(lifetime.signal,readCopies.signal));
  try{
    // A damaged automatic checkpoint must not hide a separate manual copy.
    let readError:unknown;
    const workspace=await legacy.ready.catch(error=>{readError=error;return undefined;});
    if(!current())return;
    if(workspace){
      const names=workspace.head.names??workspace.project;
      const encoded=encodeProject(workspace.project.document,new AssetVault(workspace.project.assets),names);
      await importProject(names.fileName??"旧版画板.mgcanvas",()=>undefined,
        {draftId:allocateId("draft"),recovery:{read:()=>encoded,draft:workspace.head.draft,copyOnly:true}});
      return;
    }
    const result=await copies.inspect(),slot=result.defaultCopy??result.choices[0];
    if(!current())return;
    const stored=slot&&await copies.readCopy(slot,result.copies[slot]);
    if(!current())return;
    if(stored){
      await importProject(stored.project.fileName??"旧版画板.mgcanvas",()=>stored.bytes);
      if(stored.recovered)recoveredCopyNotice();
      return;
    }
    if(readError)throw readError;
    savedHint=tr("没有可打开的旧版现场");
  }catch(error){if(current())savedHint=tr("旧版现场读取失败 · ")+String(error);}
  finally{legacy.recovery.dispose();readCopies.abort();updateStatus();}
}
function recoveryChoice(fileName:string,original:boolean,copyOnly:boolean,firstFrame?:boolean):Promise<string>{
  const dialog=required<HTMLDialogElement>("desktop-project-recovery");
  const message=copyOnly?tr("原工程已变化或无法读取。可将恢复文件打开为单独的画板。"):
    tr("已找到上次编辑的恢复记录。请选择恢复编辑或打开原工程。");
  present(()=>{
    ui.patch("project-recovery-message",{caption:fileName+" · "+message});
    ui.patch("open-original-project",{hidden:!original});
    ui.patch("restore-project",{caption:copyOnly?tr("恢复为副本"):tr("恢复编辑")});
  });
  const choice=chooseDialog(dialog,lifetime.signal);
  if(firstFrame&&dialog.open)void showDesktopOpeningProject().catch(()=>dialog.close("cancel"));
  return choice;
}
type DesktopImport=Partial<DesktopOpen>&{draftId?:string;placement?:{fileId:string;view?:ProjectNames["view"]}};
async function prepareProjectView(project:OpenProjectPackage,check:()=>void,previews?:ImageCache,issues?:RescueIssue[]){
  // Embedded images already passed header and asset validation. The visible
  // scene requests their bitmaps through the same bounded cache as pictures.
  const embedded=new Set<Id>();
  if(previews&&project.assets.length)for(const item of Object.values(project.document.objects))
    if(isCard(item))for(const m of item.content.media??[])embedded.add(m.assetId);
  const failed=new Map<Id,string>();
  previews?.prepareProject(project.assets);
  if(previews)for(const {meta,bytes} of project.assets){
    check();
    if(!isImageAsset(meta)||embedded.has(meta.id))continue;
    try{
      const decoded=await decodeBrowserImage(bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight},
        {signal:lifetime.signal,pixelLimit:previews.pixelLimit});
      if(decoded.width!==meta.pixelWidth||decoded.height!==meta.pixelHeight){
        releaseBitmap(decoded.handle);throw new Error(tr("项目图片尺寸不一致。"));
      }
      previews.add(meta.id,decoded.handle,false);
    }catch(error){
      check();
      if(!issues)throw error;
      failed.set(meta.id,tr("图片无法显示，已保留原始文件。")+(error instanceof Error?error.message.slice(0,180):""));
    }
  }
  if(issues&&failed.size){
    const linked=new Set<Id>();
    for(const item of Object.values(project.document.objects))for(const id of objectAssetIds(item)){
      const reason=failed.get(id);
      if(reason){linked.add(id);issues.push({path:"assets."+id,reason,objectId:item.id});}
    }
    for(const [id,reason] of failed)if(!linked.has(id))issues.push({path:"assets."+id,reason});
  }
  check();
  const doc=project.document;
  return doc.order.length>=1024?SceneProjection.prepare(doc,async()=>{await yieldToEditor();check();}):undefined;
}
type ImportResult={ok:true;revision:string;fileName:string}|{ok:false;code:"BUSY"|"CANCELLED"|"INVALID";message:string};
function importReadiness(native?:DesktopImport):{blocked:ImportResult}|{field:typeof textOverlay.field|undefined}{
  if(reopening||desktopFiles&&(saving||importsBusy()||closingDesktop))return {blocked:{ok:false,code:"BUSY",message:tr("文件操作正在进行。")}};
  if(desktopFiles&&!dayEditor.finish())return {blocked:{ok:false,code:"BUSY",message:tr("请先完成日程编辑。")}};
  const field=native?.fileId?textOverlay.field:undefined;
  if(desktopFiles&&!native?.fileId){
    textOverlay.finishOutside(null);
    if(textOverlay.active)return {blocked:{ok:false,code:"BUSY",message:tr("请先完成正在输入的文字。")}};
  }
  return {field};
}
function recoveryNeedsCopy(native:DesktopRecovery,project:OpenProjectPackage|undefined,recovered:OpenProjectPackage){
  return native.copyOnly||!project||project.recoveredVersion!==undefined||recovered.recoveredVersion!==undefined||
    !!project.rescueIssues?.length||!!recovered.rescueIssues?.length;
}
function importedBaseline(bytes:ProjectInput|undefined){
  // Split startup reads are legacy archives without history. Rebuild a
  // complete baseline before the first edit instead of keeping a ZIP tail.
  return bytes instanceof Blob?bytes:bytes===undefined?undefined:
    typeof bytes==="string"&&isProjectArchiveWire(bytes)?new Blob([decodeBase64(bytes.slice(bytes.indexOf("\n")+1),MAX_PROJECT_CHARS)]):
    new Blob([typeof bytes==="string"?bytes:Uint8Array.from(bytes)]);
}
function protectUnopenedBoard(bytes:ProjectInput|undefined){
  if(activeCopy&&isSaveSlot(activeCopy)&&importedVersion&&importedVersion!==2&&copyVersion(activeCopy)===importedVersion&&
    localCopies!.baseline(activeCopy)!==undefined&&localCopies!.baseline(activeCopy)!==bytes)unopenedLocalBoard=true;
}
async function importProject(fileName:string,read:()=>ProjectInput|undefined|Promise<ProjectInput>,native?:DesktopImport,access?:DocumentAccess):Promise<ImportResult>{
  const ready=importReadiness(native);
  if("blocked" in ready)return ready.blocked;
  const {field}=ready;
  const generation=editor.generation;
  let revision=editor.history.revision;
  const workspace=required("workspace");
  applyInkActions(ink.interrupt());reopening=true;savedHint=undefined;
  if(desktopFiles){workspace.inert=true;updateEmptyHint();}
  updateStatus();
  function stillCurrent(){
    lifetime.signal.throwIfAborted();
    return generation===editor.generation&&revision===editor.history.revision&&
      (!native||!projectOpenBlockers().some(reason=>reason!=="REOPENING"));
  }
  const superseded=Symbol("project open superseded");
  let previews:ImageCache|undefined;
  let preparing:Promise<SceneProjection|undefined>|undefined,previewDoc:BoardDocument|undefined;
  function check(){if(!stillCurrent())throw superseded;}
  const viewMode=desktopFiles?preference("boardView"):"file";
  function preview(doc:BoardDocument,fileView?:ProjectNames["view"]){
    check();
    previewDoc=doc;
    const prepare=doc.order.length<1024?Promise.resolve(new SceneProjection(doc)):
      SceneProjection.prepare(doc,async()=>{await yieldToEditor();check();if(previewDoc!==doc)throw superseded;});
    preparing=prepare.then(projection=>{
      if(previewDoc!==doc||!stillCurrent())return;
      size();
      if(width&&height){
        startupPreview={projection,theme:doc.theme,view:restoredView(viewMode,fileView,native?.placement?.view)};
        displayFrame(performance.now(),true);
        void showDesktopOpeningProject().catch(()=>{}); // Normal completion also reveals the window.
      }
      return projection;
    }).catch(()=>undefined);
  }
  function changed():ImportResult{
    savedHint=tr("已有新修改，未切换画板");
    return {ok:false,code:"BUSY",message:savedHint};
  }
  function cleanUpImport(){
    previewDoc=undefined;
    if(startupPreview){startupPreview=undefined;showZoom(editor.camera.zoom);invalidate();}
    previews?.reset();
    if(desktopFiles)workspace.inert=false;
    reopening=false;
    if(desktopFiles&&!lifetime.signal.aborted)updateEmptyHint();
    if(field?.isConnected&&document.hasFocus())field.focus({preventScroll:true});
    desktopAutosave?.schedule();updateStatus();
  }
  function importFailure(error:unknown):ImportResult{
    if(error===superseded)return changed();
    if(native)lifetime.signal.throwIfAborted();
    const reason=error instanceof Error?error.message:tr("无法打开工程。");
    const message=native?.fileId?reason+"\n"+tr("请保留原件，先检查「文件 → 历史版本」。若有旧版 .mgcanvas-history 文件夹，可将其中的画板复制到别处打开。"):reason;
    if(!native?.restoreLast)savedHint=tr("打开失败 · ")+message;
    return {ok:false,code:"INVALID",message};
  }
  try{
    const startup=native?.startup&&{...native.startup,preview};
    const decode=(value:ProjectInput)=>readProjectForOpen(value,lifetime.signal,startup,true);
    let bytes:ProjectInput|undefined;
    let project:OpenProjectPackage|undefined,draft:TextDraft|undefined,fileId=native?.fileId,useRecovery=false,decodeError:unknown;
    try{
      bytes=await read();
      if(!stillCurrent())return changed();
      if(bytes!==undefined)project=await decode(bytes);
    }catch(error){decodeError=error;}
    if(!stillCurrent())return changed();
    let rescued=false;
    const publishedCount=project?.document.order.length;
    let publishedBeforeRecovery:Blob|undefined;
    async function restoreJournal(native:DesktopImport,recovery:DesktopRecovery):Promise<ImportResult|undefined>{
      try{
        const recoveryBytes=await recovery.read();
        const recovered=await readProjectForOpen(recoveryBytes,lifetime.signal,undefined,true);
        if(!stillCurrent())return changed();
        let recoveredDraft:TextDraft|undefined;
        try{recoveredDraft=checkedHead({version:1,token:"desktop",camera:editor.camera,draft:recovery.draft??undefined}).draft;}
        catch{/* A valid project can still be restored without the draft. */}
        const copyOnly=recoveryNeedsCopy(recovery,project,recovered);
        const choice=native.draftId?"restore":await recoveryChoice(fileName,Boolean(project),copyOnly,native.firstFrame);
        if(!stillCurrent())return changed();
        if(choice!=="restore"&&(choice!=="original"||!project))return {ok:false,code:"CANCELLED",message:tr("已取消打开项目。")};
        if(choice==="restore"){
          if(copyOnly)fileId=undefined;
          else if(project&&publishedCount)publishedBeforeRecovery=await archiveForOpen(project,readProjectNames(project),lifetime.signal);
          rescued=!!copyOnly&&!native.draftId;
          project=recovered;bytes=recoveryBytes;draft=recoveredDraft;useRecovery=true;
        }
      }catch(error){
        check();
        // A valid journal envelope can still contain a broken project.
        // Continue to the path-bound store when both decoders failed.
        if(!project)decodeError??=error;
      }
    }
    async function recoverDesktopVersion(fileId:string){
      // A path is known only to the host. Never pick a backup by display name.
      const files=await listDesktopVersions(fileId).catch(()=>[]);
      for(const file of files){
        if(file.encrypted)break;
        try{
          check();
          const candidate=await readDesktopVersion(file.id,undefined,fileId);
          project=await readProjectForOpen(candidate,lifetime.signal);
          bytes=candidate;rescued=true;break;
        }catch{check();}
      }
    }
    async function recoverAndroidVersion(access:DocumentAccess,versions:NonNullable<typeof versionLibrary>){
      for(const item of await versions.list(androidVersionKey(access.key)).catch(()=>[])){
        try{
          check();
          const candidate=await versions.read(item.id);
          project=await readProjectForOpen(candidate,lifetime.signal);
          bytes=candidate;rescued=true;break;
        }catch{check();}
      }
    }
    if(native?.recovery){
      const stop=await restoreJournal(native,native.recovery);
      if(stop)return stop;
    }
    if(!project&&native?.fileId&&!native.encrypted)await recoverDesktopVersion(native.fileId);
    if(!project&&access&&versionLibrary&&versionsEnabled())await recoverAndroidVersion(access,versionLibrary);
    if(!project)throw decodeError??new Error(tr("无法读取工程或恢复文件。"));
    function openIssues(project:OpenProjectPackage){
      const issues=[...(project.rescueIssues??[])];
      if(rescued&&decodeError&&!issues.length)issues.push({path:fileName,
        reason:tr("原件无法读取，已打开独立副本。")+(decodeError instanceof Error?decodeError.message.slice(0,320):"")});
      if(project.recoveredVersion!==undefined||rescued||issues.length){
        rescued=true;fileId=undefined;access=undefined;useRecovery=true;
      }
      return issues;
    }
    const issues=openIssues(project);
    if(!stillCurrent())return changed();
    async function prepareBaseline(project:OpenProjectPackage){
      let baseline=importedBaseline(bytes);
      if(project.rescueIssues?.length){
        // Make the pre-edit copy available to undo a later save. A failure to
        // package history must never prevent the verified document from opening.
        try{
          baseline=await archiveForOpen(project,readProjectNames(project),lifetime.signal,startup?undefined:baseline);
        }catch(error){
          check();
          issues.push({path:fileName,reason:tr("未能创建编辑前的恢复快照，请保留原文件。")+(error instanceof Error?error.message.slice(0,180):"")});
          baseline=undefined;
        }
      }else if((startup&&!useRecovery)||!baseline){
        baseline=await archiveForOpen(project,readProjectNames(project),lifetime.signal);
      }else if(baseline instanceof File){
        // An OS-backed File can become unreadable after a provider replaces it.
        baseline=new Blob([await baseline.arrayBuffer()]);
      }
      return baseline;
    }
    let baseline=await prepareBaseline(project);
    let localView:ProjectNames["view"];
    const doc=project.document;
    if(!native?.firstFrame)previews=createImageCache();
    const prepared=previewDoc===doc?await preparing:undefined;
    const projection=prepared??await prepareProjectView(project,check,previews,issues);
    function preparedPackage(project:OpenProjectPackage){
      const opened=issues.length?{...project,rescueIssues:issues}:project;
      if(issues.length){
        rescued=true;fileId=undefined;access=undefined;useRecovery=true;
        if(!native?.encrypted)fileName=fileName.replace(/\.(mgcanvas|json)$/i,"")+tr("（恢复副本）")+".mgcanvas";
      }
      return opened;
    }
    const opened=preparedPackage(project);
    if(!stillCurrent())return changed();
    let recentId:string|undefined;
    async function bindDesktop():Promise<ImportResult>{
      if(native?.fileId&&textOverlay.active){
        textOverlay.finishOutside(null);
        if(textOverlay.active)return {ok:false,code:"BUSY",message:tr("请先完成正在输入的文字。")};
        revision=editor.history.revision;
      }
      if(!await preserveDesktopBeforeOpen())throw new Error(tr("当前画板的恢复文件尚未写入。"));
      if(!stillCurrent())return changed();
      if(native?.encrypted&&!fileId){
        // Recovery copies cannot pass through the ordinary untitled-board autosave path.
        const archive=await archiveForOpen(opened,projectMetadata(opened),lifetime.signal,baseline);
        const saved=await writeProtectedProject(archive,"copy",!doc.order.length);
        if(!saved)return {ok:false,code:"CANCELLED",message:tr("已取消打开项目。")};
        fileId=saved.fileId;fileName=saved.fileName;baseline=archive;
        if(saved.versionWarning)warnVersion(saved.versionWarning);
      }else await bindDesktopProject(desktopFileId,fileId,native?.draftId);
      if(native?.encrypted)setProtectedBoard(true);
      await startupPlacement;
      if(desktopFiles&&fileId)localView=native?.placement?.fileId===fileId?native.placement.view:await restoreDesktop(true);
      return android?bindAndroid():finishImport();
    }
    async function bindAndroid():Promise<ImportResult>{
      if(!await keepAndroidBoard(false,!!original&&access?.key===original.origin.key))return {ok:false,code:"BUSY",message:tr("应用内保存失败，请检查可用空间或导出工程。")};
      if(library&&access){
        const recent=await library.list();
        const source=access.key+":"+access.hash;
        recentId=recent.find(item=>item.source===source)?.id;
      }
      if(!stillCurrent())return changed();
      return finishImport();
    }
    function finishImport():ImportResult{
      startupPreview=undefined;
      if(desktopFiles&&!native?.encrypted)setProtectedBoard(false);
      if(desktopFiles)workspace.inert=false;
      reopening=false;
      const install=()=>adopt(opened,Boolean(fileId)&&!useRecovery,{title:opened.title,fileName},draft,fileId,native?.encrypted?undefined:native?.draftId,saved=>{
        if(previews){imageCache=previews;previews=undefined;}
        openingProjection=projection;
        editor.openValidated(doc,saved);
      },undefined,localView,viewMode);
      if(native?.firstFrame){
        present(install);
        size();displayFrame(performance.now(),true);
      }else install();
      archiveBase=baseline;
      if(fileId)desktopPublished=baseline;
      if(fileId&&useRecovery&&publishedCount!==undefined){
        desktopSavedCount=publishedCount;desktopPublished=publishedBeforeRecovery;
      }
      if(android&&access){
        if(recentId)androidBoardId=recentId;
        bindAndroidDocument({key:access.key,hash:access.hash,dirty:false},access,baseline);
      }
      if(rescued){
        chooseFirstPath=desktopFiles&&!fileId;
        showCanvasNotice(issues.length?tr("请保留原文件。检查标记的内容后，将恢复副本另存到新位置。"):
          tr("已从历史版本恢复副本，原文件保持不变。请检查内容并另存。"));
      }else if(opened.historyWarning)warnVersion(opened.historyWarning);
      refreshThumbnail=Boolean(fileId&&thumbnails&&!desktopEncrypted);
      if(native?.warning&&fileId===native.fileId)showCanvasNotice(mac?tr("恢复记录与工程不匹配，原记录已保留。"):tr("恢复记录与工程不匹配，原记录已保留。请另存加密副本。"));
      protectUnopenedBoard(bytes);
      if(native&&!draft)canvas.focus({preventScroll:true});
      savedHint=useRecovery?tr("已恢复编辑"):tr("项目已打开");recovery?.flush();
      return {ok:true,revision:currentLocalCommands().status().revision,fileName};
    }
    if(desktopFiles)return await bindDesktop();
    if(android)return await bindAndroid();
    return finishImport();
  }catch(error){return importFailure(error);}
  finally{cleanUpImport();}
}
const boardDownloads=createBoardDownloads();
function createBoardDownloads(){
  if(webJoin)return new BoardDownloads(async()=>null);
  if(android)return new BoardDownloads((file,name)=>saveAndroidFile(file,name,lifetime.signal));
  if(!mac)return new BoardDownloads();
  return new BoardDownloads(async(file,name)=>{
    if(!desktopEncrypted)return saveMacFile(file,name,lifetime.signal);
    if(!desktopFileId||!window.confirm(tr("将生成不受密码保护的内容。")+"\n"+tr("任何拿到导出内容的人都能查看。确定继续吗？")))return null;
    return saveMacFile(file,name,lifetime.signal,desktopFileId);
  });
}
function sourceLabel(item:AttachmentObject){
  const path=externalFiles.path(item);
  const ref=path?referenceTo(path,externalFiles.target):item.reference;
  return [ref?.kind==="absolute"?tr("本机路径"):tr("相对路径"),ref?.path,externalFiles.description(item)].join(" · ");
}
function attachmentCommands(item:AttachmentObject){
  const commands:{id:string;label:string;run:()=>void}[]=[];
  if(webJoin)return commands;
  function add(id:string,label:string){
    commands.push({id,label,run:()=>void changeAttachment(item,id,label).catch(error=>clipboardStatus(label+" · "+String(error),true))});
  }
  if(item.reference){
    if(desktopFiles)add("refresh-reference",tr("刷新"));
    add("locate-reference",tr("重新定位"));
    add("locate-folder",tr("选择附件文件夹"));
    if(!editor.isLocked(item.id)&&!editor.readOnly)add("embed-reference",tr("转为附加"));
  }else if(desktopFiles&&!editor.isLocked(item.id)&&!editor.readOnly&&!ui.shareButton.read().active)add("extract-reference",tr("转为引用"));
  return commands;
}
async function changeAttachment(item:AttachmentObject,action:string,label:string){
  const {doc,generation}=editor;
  const current=()=>generation===editor.generation&&!reopening&&!closingDesktop&&!lifetime.signal.aborted&&doc===editor.doc;
  if(doc.objects[item.id]!==item||!current()||choosingDesktopFile||saving)return;
  const editable=(id:Id)=>!editor.readOnly&&!editor.isLocked(id);
  function locateGroup(folder:boolean){
    const all=attachments(doc).filter(o=>o.reference);
    const others=all.filter(o=>o!==item&&o.reference!.path===item.reference!.path&&editable(o.id));
    return folder?all:others.length&&window.confirm(tr("同时更新其他引用？"))?[item,...others]:[item];
  }
  const patches:Patch[]=[];
  if(action==="refresh-reference"){
    await externalFiles.check(false,true);
    if(current())clipboardStatus(sourceLabel(item),true);
    return;
  }
  if(action==="locate-reference"||action==="locate-folder"){
    const folder=action==="locate-folder";
    const found=await externalFiles.locate(locateGroup(folder),folder);
    if(!current())return;
    if(found){
      for(const value of found){
        if(doc.objects[value.id]!==value&&editable(value.id))patches.push({op:"putObject",value});
      }
      externalFiles.sync(true,true);
    }
  }else if(action==="embed-reference"&&editable(item.id)){
    await externalFiles.check();
    const bytes=await externalFiles.read(item);
    if(!current())return;
    await largeImports.run(current,()=>{
      const initial=new Set(vault.assetIds());
      try{
        const meta=includeFile(vault,bytes);
        if(!doc.assets[meta.id])patches.push({op:"putAsset",value:meta});
        patches.push({op:"putObject",value:embeddedFile(item,meta.id)});
        editor.commitEdit({label,patches},generation,[item.id]);
      }finally{if(editor.doc===doc)vault.retain(initial);}
    });
    return;
  }else if(action==="extract-reference"&&editable(item.id)&&!ui.shareButton.read().active){
    if(desktopEncrypted&&!window.confirm(tr("外部文件不受画板密码保护。")))return;
    const reference=await externalFiles.extract(item,vault.get(item.assetId!)?.bytes);
    if(!current()||!reference||ui.shareButton.read().active)return;
    const value=linkedFile(item,reference,reference.path.split("/").pop());
    patches.push({op:"putObject",value},...releaseObjectAssets(doc,new Set([item.id])));
  }
  if(patches.length&&current())editor.commitEdit({label,patches},generation,[item.id]);
}
async function previewProject(id:Id){
  const item=objectById(editor.doc,id);
  if(reopening||closingDesktop||editor.busy||root.querySelector("dialog[open]")||item?.kind!=="attachment"||
    previewFormat(item.name)!=="mgcanvas"||editor.isHidden(id))return;
  if(item.reference){
    try{
      const bytes=await externalFiles.read(item);
      if(editor.doc.objects[id]===item&&!lifetime.signal.aborted)showProjectViewer(root,item,bytes,interfaceTheme,lifetime.signal);
    }catch(error){clipboardStatus(String(error),true);}
    return;
  }
  const file=vault.get(item.assetId);
  if(!file||file.meta.mime!==FILE_ASSET_MIME){clipboardStatus(tr("附件数据缺失。"),true);return;}
  showProjectViewer(root,item,file.bytes,interfaceTheme,lifetime.signal);
}
async function downloadAttachment(id:Id){
  if(webJoin)return;
  const {doc}=editor,item=objectById(doc,id);
  const nativePicker=windows||android||mac;
  if(reopening||closingDesktop||nativePicker&&choosingDesktopFile||item?.kind!=="attachment"||editor.isHidden(id))return;
  if(!item.reference)return downloadResource(item);
  if(nativePicker){choosingDesktopFile=true;updateStatus();}
  try{
    if(desktopFiles){
      if(desktopEncrypted&&!window.confirm(tr("将生成不受密码保护的内容。")))return;
      await externalFiles.check();
      const error=externalFiles.issue(item);
      if(error)throw new Error(error);
      const saved=await externalFiles.extract(item);
      if(saved)clipboardStatus(tr("已保存附件 · ")+saved.path,true);
    }else{
      const bytes=await externalFiles.read(item);
      if(doc===editor.doc)await boardDownloads.download(doc,allocateId("file"),FILE_ASSET_MIME,item.name,()=>new Blob([blobBytes(bytes)]));
    }
  }catch(error){clipboardStatus(tr("保存附件失败 · ")+String(error),true);}
  finally{if(nativePicker){choosingDesktopFile=false;updateStatus();}}
}
async function downloadResource(item:Pick<CardMedia,"assetId"|"name">){
  if(webJoin)return;
  const {doc}=editor,nativePicker=windows||android||mac;
  if(reopening||closingDesktop||nativePicker&&choosingDesktopFile)return;
  const file=vault.get(item.assetId);
  if(!file){clipboardStatus(tr("附件数据缺失。"),true);return;}
  if(nativePicker){choosingDesktopFile=true;updateStatus();}
  try{
    const name=await (windows?exportToDisk(file.bytes,"attachment",item.name):
      boardDownloads.download(doc,"attachment:"+item.assetId,FILE_ASSET_MIME,item.name,
        ()=>new Blob([blobBytes(file.bytes)],{type:FILE_ASSET_MIME})));
    if(nativePicker&&name&&!lifetime.signal.aborted)clipboardStatus(tr("已保存附件 · ")+name,true);
  }catch(error){
    if(!lifetime.signal.aborted)clipboardStatus(tr("保存附件失败 · ")+String(error),true);
  }finally{if(nativePicker){choosingDesktopFile=false;updateStatus();}}
}
let exportingProject:{doc:BoardDocument;key:string;vault:AssetVault;assetRevision:number;parent?:Blob;blob:Promise<Blob>}|undefined;
async function exportToDisk(bytes:Uint8Array,format:Parameters<typeof saveDesktopExport>[1],name:string,plain=false,ticket?:string){
  if(!desktopEncrypted)return saveDesktopExport(bytes,format,name,undefined,ticket);
  const fileId=desktopFileId;
  if(!fileId||closingDesktop||reopening)return null;
  if(plain||format==="mgcanvas-editable"){
    return await requestPassword("plain",name,lifetime.signal,({password})=>
      saveDesktopExport(bytes,format,tr("未加密"),{fileId,password},ticket))??null;
  }
  if(format!=="mgcanvas"&&!window.confirm(tr("将生成不受密码保护的内容。")+"\n"+format.toUpperCase()+" · "+tr("任何拿到导出内容的人都能查看。确定继续吗？")))return null;
  return saveDesktopExport(bytes,format,format==="mgcanvas"?tr("加密画板"):name,{fileId},ticket);
}
function exportBlocked(nativePicker:boolean){
  return !!webJoin||reopening||textOverlay.active||nativePicker&&(choosingDesktopFile||saving||importsBusy()||closingDesktop);
}
function exportSnapshot(encoding:"archive"|"editable",plain:boolean){
  const {generation}=editor,source=editor.doc,doc=projectSnapshot(),{title}=projectNames,revision=editor.history.revision;
  const boardTitle=currentBoardTitle();
  const metadata={title,largeAssets:projectNames.largeAssets,view:android?projectNames.view:desktopFiles&&preference("boardView")==="file"?currentView():undefined};
  const key=JSON.stringify([encoding,metadata]),name=(android||mac||ui.offline?exportFileStem(boardTitle)||tr("画板"):doc.id)+".mgcanvas";
  // Only reuse a successful export of this exact snapshot. Undoing back
  // to an old document after another export must keep the newer ZIP parent.
  const assets=vault,assetRevision=assets.revision;
  const cacheable=encoding==="archive"&&!plain&&!desktopEncrypted&&!thumbnails&&!timers?.advancing();
  const repeat=cacheable&&lastArchiveExport&&lastArchiveExport.doc===doc&&lastArchiveExport.vault===assets&&
    lastArchiveExport.assetRevision===assetRevision&&lastArchiveExport.key===key?lastArchiveExport:undefined;
  const downloadKey=encoding==="archive"?repeat?.downloadKey??key+allocateId("export"):key;
  return {generation,source,doc,revision,boardTitle,metadata,key,name,assets,assetRevision,cacheable,repeat,downloadKey};
}
async function exportProjectFile(encoding:"archive"|"editable",plain=false){
  const nativePicker=windows||android||mac;
  if(exportBlocked(nativePicker))return;
  const {generation,source,doc,revision,boardTitle,metadata,key,name,assets,assetRevision,cacheable,repeat,downloadKey}=exportSnapshot(encoding,plain);
  if(nativePicker){choosingDesktopFile=true;savedHint=undefined;updateStatus();}
  function expired(){return generation!==editor.generation||lifetime.signal.aborted;}
  function pendingExport(){
    const parent=encoding==="archive"&&!plain?archiveParent():undefined;
    if(exportingProject&&(exportingProject.doc!==doc||exportingProject.key!==key||exportingProject.parent!==parent||
        exportingProject.vault!==assets||exportingProject.assetRevision!==assetRevision))return;
    const pending=exportingProject??={doc,key,vault:assets,assetRevision,parent,blob:repeat&&parent?Promise.resolve(parent):encoding==="archive"?
      previewArchive(doc,projectDownload(doc,assets,metadata,encoding,lifetime.signal,undefined,parent)):
      projectDownload(doc,vault,metadata,encoding,lifetime.signal)};
    return pending;
  }
  function recordExport(saved:string,produced?:Blob){
    if(encoding==="archive"&&produced&&!plain){
      const rebase=desktopFileId&&desktopChanged&&archiveBase!==produced;
      rememberArchive(produced);
      // A checkpoint already in flight may still refer to the parent
      // from before this export. Queue its replacement even if it succeeds.
      if(rebase)desktopAutosave?.changed();
      if(cacheable)lastArchiveExport={doc,vault:assets,assetRevision,key,downloadKey};
      if(mac||android)void versionLibrary?.save(versionSource({doc,names:projectNames,androidBoardId,androidOrigin:original?.origin}),produced).catch(versionFailure);
    }
    savedHint=nativePicker?tr("已导出工程 · ")+saved:tr("已生成项目下载");
    if(ui.offline&&practice&&encoding==="archive"&&source===editor.doc){
      practice.savedDocument=source;
      ui.patch("practice-saved-path",{caption:saved});
      updateChrome();
    }
    if(android&&encoding==="archive")editor.markSaved(generation,revision);
    if(nativePicker)showCanvasNotice(savedHint);
  }
  async function downloadSnapshot(){
    let produced:Blob|undefined;
    let download=windows||desktopEncrypted||encoding==="archive"?undefined:boardDownloads.repeat(doc,key,name);
    if(!download){
      const pending=pendingExport();if(!pending)return;
      try{
        const blob=await pending.blob;
        if(lifetime.signal.aborted||nativePicker&&generation!==editor.generation)return;
        if(windows||desktopEncrypted){
          const bytes=new Uint8Array(await blob.arrayBuffer());
          if(lifetime.signal.aborted||generation!==editor.generation)return;
          download=exportToDisk(bytes,encoding==="editable"?"mgcanvas-editable":"mgcanvas",boardTitle,plain);
        }else download=boardDownloads.download(doc,downloadKey,blob.type,name,()=>blob);
        produced=blob;
      }finally{if(exportingProject===pending)exportingProject=undefined;}
    }
    const saved=await download;
    if(saved&&generation===editor.generation&&!lifetime.signal.aborted)recordExport(saved,produced);
  }
  async function exportAttachments(snapshot:BoardDocument,items:ReturnType<typeof attachments>,option:NonNullable<Awaited<ReturnType<typeof attachmentOptions>>>){
    const linked=option.mode==="link",pack=linked&&option.pack;
    const stem=safeFilename(exportFileStem(boardTitle)||tr("画板"));
    const folder=linked&&!desktopFiles&&(pack||items.some(o=>!o.reference))?await browserDestination(stem,pack):undefined;
    if(linked&&!pack&&!externalFiles.base&&items.some(o=>o.reference?.kind==="relative")&&
      !window.confirm(tr("无法确定原位置，是否按本画板目录保留相对引用？")))return;
    const destination=linked&&desktopFiles?await externalFiles.prepare(stem,pack):undefined;
    if(linked&&desktopFiles&&!destination)return;
    let finished=false;
    async function writeFiles(){
      if(expired())return;
      const filename=destination?.path.split("/").pop()??stem+".mgcanvas";
      const output=await largeImports.run(()=>!expired(),
        ()=>planAttachments(snapshot,assets,option,item=>externalFiles.read(item),filename,externalFiles.base,destination?.path));
      if(!output||expired())return;
      const {files}=output;
      const blob=await projectDownload(output.doc,output.vault,metadata,encoding,lifetime.signal);
      if(expired())return;
      const format=encoding==="editable"?"mgcanvas-editable":"mgcanvas";
      let saved:string|null|undefined;
      async function writeBrowserFolder(folder:NonNullable<Awaited<ReturnType<typeof browserDestination>>>){
        const entries=new Map<string,Blob>();
        for(const {name,item} of files){
          const bytes=item.reference?await externalFiles.read(item):assets.get(item.assetId)?.bytes;
          if(!bytes)throw new Error(tr("附件数据缺失。"));
          entries.set(name,new Blob([blobBytes(bytes)]));
        }
        entries.set(filename,blob);
        await folder(entries);
      }
      if(destination){
        const bytes=new Uint8Array(await blob.arrayBuffer());
        if(!await exportToDisk(bytes,format,stem,plain,destination.id))return;
        for(const file of files){
          if(expired())return;
          const id=file.item.assetId;
          await externalFiles.stage(destination.id,file,id?assets.get(id)?.bytes:undefined);
        }
        if(expired())return;
        saved=await externalFiles.finish(destination.id,true);
        finished=true;
        if(pack&&window.confirm(tr("打包完成。打开文件夹？")))await externalFiles.reveal();
      }else if(folder){
        await writeBrowserFolder(folder);
        saved=filename;
      }else if(desktopFiles){
        saved=await exportToDisk(new Uint8Array(await blob.arrayBuffer()),format,stem,plain);
      }else saved=await boardDownloads.download(output.doc,allocateId("export"),blob.type,filename,()=>blob);
      if(saved)clipboardStatus(tr("已导出工程 · ")+saved,true);
    }
    try{await writeFiles();}
    finally{
      if(destination&&!finished)await externalFiles.finish(destination.id,false).catch(()=>{});
    }
  }
  try{
    const snapshot=timers?.snapshot()??source;
    const items=attachments(snapshot);
    const history=encoding==="archive"&&!plain?archiveParent():undefined;
    const detach=externalFiles.seen||hasReferences(snapshot)||!!history&&await archiveHasReferences(history,lifetime.signal);
    if(items.length||detach){
      if(hasReferences(snapshot))await externalFiles.check();
      const option=items.length?await attachmentOptions(snapshot,assets,externalFiles,id=>editor.isHidden(id),desktopEncrypted,lifetime.signal):{mode:"embed" as const};
      if(!option||generation!==editor.generation||lifetime.signal.aborted)return;
      // Never publish conversion artifacts into autosave, ZIP history, export caches or the live vault.
      if(option.mode==="link"||detach){
        await exportAttachments(snapshot,items,option);
        return;
      }
    }
    await downloadSnapshot();
  }catch(error){
    if(!lifetime.signal.aborted&&generation===editor.generation){
      if(error instanceof DOMException&&error.name==="AbortError")return;
      savedHint=nativePicker?tr("导出工程失败 · ")+String(error):error instanceof Error?error.message:tr("无法导出项目。");
      showCanvasNotice(savedHint);
    }
  }finally{
    if(nativePicker)choosingDesktopFile=false;
    if(!lifetime.signal.aborted)updateStatus();
  }
}
ui.on("project-export","click",()=>exportProjectFile("archive"));
ui.on("board-versions","click",()=>void browseVersions());
function historyBrowserBlocked(){
  return bridgePage||webJoin||portable||reopening||choosingDesktopFile||saving||closingDesktop||
    securityBusy||ui.shareButton.read().active||textOverlay.active||root.querySelector("dialog[open]");
}
async function browseVersions(){
  if(historyBrowserBlocked())return;
  const generation=editor.generation,revision=editor.history.revision,base=archiveBase;
  const active=()=>!lifetime.signal.aborted&&generation===editor.generation&&revision===editor.history.revision&&
    !reopening&&!closingDesktop&&!saving&&!ui.shareButton.read().active;
  try{
    const selected=await showVersions(base,{
      enabled:async()=>windows?(await desktopProjectPreferences()).versionHistory===true:versionsEnabled(),
      setEnabled:async value=>{
        if(windows){
          const preferences=await desktopProjectPreferences({key:"versionHistory",value});
          if(preferences.versionHistory!==value)throw new Error();
        }else{
          if(!versionLibrary)throw new Error();
          if(value)await versionLibrary.list();
          setVersionsEnabled(value);
        }
        ui.patch("desktop-local-history",{"aria-checked":value});
      },
      list:async()=>{
        if(windows)return (await listDesktopVersions()).map(item=>({...item,title:item.fileName,group:item.boardId}));
        if(!versionLibrary)throw new Error();
        return (await versionLibrary.list()).map(item=>({...item,group:item.key}));
      },
    },lifetime.signal);
    if(!selected||!active())return;
    let blob:Blob,encrypted=false,title=currentBoardTitle();
    if("local" in selected){
      const file=selected.local;
      title=file.title;encrypted=!!file.encrypted;
      if(encrypted){
        const unlocked=await requestPassword("unlock",title,lifetime.signal,({password})=>readDesktopVersion(file.id,password));
        if(!unlocked)return;
        blob=unlocked;
      }else blob=windows?await readDesktopVersion(file.id):await versionLibrary!.read(file.id,true);
    }else{
      if(!base)return;
      const item=await readProjectVersion(base,selected.index,lifetime.signal);
      encrypted=desktopEncrypted;
      blob=await projectDownload(item.document,new AssetVault(item.assets),readProjectNames(item),"archive",lifetime.signal);
    }
    if(!active()){showCanvasNotice(tr("已有新修改，未切换画板"));return;}
    if(!desktopFiles&&!android&&!canReplace(tr("放弃当前未保存的修改，打开历史副本？")))return;
    const name=title.replace(/\.mgcanvas$/i,"")+tr("（恢复副本）")+".mgcanvas";
    const result=await importProject(name,()=>blob,encrypted?{encrypted:true}:undefined);
    if(!result.ok){if(result.code!=="CANCELLED")showCanvasNotice(result.message);return;}
    chooseFirstPath=desktopFiles&&!desktopFileId;
    if(android)await keepAndroidBoard(true);
    showCanvasNotice(tr("已从历史版本恢复副本，原文件保持不变。请检查内容并另存。"));
  }catch{
    if(!lifetime.signal.aborted)showCanvasNotice(tr("无法恢复这个版本，请选择其他版本。"));
  }finally{
    if(!lifetime.signal.aborted)updateStatus();
  }
}
ui.on("project-export-editable","click",()=>exportProjectFile("editable"));
ui.on("project-export-markdown","click",()=>void exportBoardMarkdownFile());
ui.on("project-export-html","click",()=>void exportBoardHtmlFile());
// Freeze the exposed canvas before loading fonts. The backing canvas extends
// underneath docked panels and the editor camera may still be in motion.
function exportViewport(){
  zoomMotion.cancel();
  const {left,top,right,bottom}=overlayViewport(viewport.getBoundingClientRect());
  return {min:screenToWorld({x:left,y:top},editor.camera),max:screenToWorld({x:right,y:bottom},editor.camera)};
}
let preparingPrint=false;
ui.on("project-print","click",async()=>{
  if(desktopEncrypted&&!window.confirm(tr("将生成不受密码保护的内容。")+"\n"+tr("任何拿到导出内容的人都能查看。确定继续吗？")))return;
  if(preparingPrint||ui.printSource.read()||textOverlay.inComposition||importsBusy()||lockControlsBusy()||root.querySelector("dialog[open]"))return;
  textOverlay.finishOutside(null);
  if(!canUseMindMapFile())return;
  dismissArrange(false);
  for(const popover of headerPopovers)(popover.parentElement as HTMLDetailsElement).open=false;
  const printView=exportViewport();
  const {doc,generation,hiddenIds,selectedIds,selectedTopics}=editor,mask=interactionMask;
  const topic=singleTopicSelection(),ranges=topic?new Map([[topic.mapId,new Set([topic.topicId])]]):selectedTopics;
  const current=()=>!lifetime.signal.aborted&&generation===editor.generation&&editor.doc===doc&&editor.hiddenIds===hiddenIds&&mask===interactionMask;
  preparingPrint=true;
  try{
    await prepareWriting(doc.theme);await document.fonts.ready;
    const control=editor.programmingEnabled&&doc.schemaVersion>=9&&doc.order.some(id=>isComponent(doc.objects[id]))?
      (await import("./interaction-workbench.ts")).printControls(editor,canvas):undefined;
    if(!current()||!canUseMindMapFile()||root.querySelector("dialog[open]"))return;
    const selection=selectionScene(doc,selectedIds,mask??hiddenIds,ranges,projector);
    // Capture live timer faces once. Changing the crop or the page batch must
    // not reset a paused clock or advance the time between sheets.
    const scene=projector.all();
    const faces=timers?new Map(timers.paint(scene.filter(g=>doc.objects[g.id]?.kind==="timer")).map(g=>[g.id,g])):undefined;
    const snapshot=(groups:readonly DrawGroup[])=>faces?.size?groups.map(g=>faces.get(g.id)??g):groups;
    ui.printSource.set({title:currentBoardTitle(),theme:doc.theme,all:snapshot(scene),selection:snapshot(selection),view:printView,control,
      print:mac?printMacDocument:undefined,
      query:area=>snapshot(projector.query(area)),asset:id=>vault.get(id),current,finish:()=>{
        ui.printSource.set(undefined);
        if(!lifetime.signal.aborted)canvas.focus({preventScroll:true});
      }});
  }catch(error){if(current())showCanvasNotice(tr("无法生成打印预览。")+String(error));}
  finally{preparingPrint=false;}
});

async function openPngDialog(initial:PngSource["initial"]){
  const available=()=>canUseMindMapFile()&&!importsBusy()&&!ui.pngSource.read()&&!root.querySelector("dialog[open]");
  if(!available())return;
  const view=exportViewport(),mask=interactionMask;
  const {doc,generation,hiddenIds,selectedIds,selectedTopics}=editor,topic=singleTopicSelection();
  const ranges=topic?new Map([[topic.mapId,new Set([topic.topicId])]]):selectedTopics;
  const hidden=mask??hiddenIds;
  const current=()=>!lifetime.signal.aborted&&editor.generation===generation&&editor.doc===doc&&
    editor.hiddenIds===hiddenIds&&mask===interactionMask;
  await prepareWriting(doc.theme);await document.fonts.ready;
  if(!current()||!available())return;
  const selection=selectionScene(doc,selectedIds,hidden,ranges,projector);
  if(initial==="selected"&&!selection.length)throw new Error(tr("请先选中可见对象。"));
  const all=buildScene(hidden.size?{...doc,order:doc.order.filter(id=>!hidden.has(id))}:doc);
  const selectionKey=[selectedIds,Array.from(ranges,([id,range])=>[id,[...range]])];
  const source:PngSource={
    initial,title:currentBoardTitle(),view,all,selection,query:area=>inRegion(all,area),
    label:id=>ranges.has(id)?names.mindmap:title(doc.objects[id]),
    workspaceTheme:interfaceTheme,surface:ui.canvasSurface.read()?.surface,pattern:ui.canvasBackground.read(),theme:doc.theme,
    current,asset:id=>vault.get(id),
    finish(){
      if(ui.pngSource.read()!==source)return;
      ui.pngSource.set(undefined);
      if(!lifetime.signal.aborted)canvas.focus({preventScroll:true});
    },
    async save(plan,signal,progress,saving){
      if(choosingDesktopFile)return;
      const check=()=>{
        signal.throwIfAborted();
        if(!current())throw new Error(tr("画板内容已更新，请关闭窗口后重新导出。"));
      };
      check();
      const {batch,items}=plan,{target}=items[0];
      const format=batch?"zip":"png";
      const stem=source.title+(batch?"-PNG":target.kind==="all"?"":target.kind==="selected"?tr("-选区"):"-"+target.name);
      const file=(exportFileStem(stem)||tr("画板"))+"."+format;
      const key=JSON.stringify([format,[...hidden],selectionKey,items.map(({target,options})=>[target.id,target.name,options])]);
      choosingDesktopFile=true;updateStatus();
      try{
        let name:string|null;
        const repeat=windows?undefined:boardDownloads.repeat(doc,key,file);
        if(repeat){
          if(android||mac)saving();
          name=await repeat;
        }else{
          const blob=await exportPng(source,plan,signal,progress,android);
          check();
          if(windows){
            const bytes=new Uint8Array(await blob.arrayBuffer());
            check();saving();
            name=await exportToDisk(bytes,format,stem);
          }else{
            if(android||mac)saving();
            name=await boardDownloads.download(doc,key,blob.type,file,()=>blob);
          }
        }
        if(name&&current()){
          source.finish();
          savedHint=tr("已导出 PNG · ")+name;
          showCanvasNotice(savedHint);
        }
      }finally{
        choosingDesktopFile=false;
        if(!lifetime.signal.aborted){
          if(editor.generation!==generation)source.finish();
          updateStatus();
        }
      }
    }
  };
  ui.pngSource.set(source);
}
async function selectionImage(action:"copy"|"export",format:"png"|"svg"){
  if(webJoin&&action==="export")return;
  if(!canUseMindMapFile()||importsBusy()||root.querySelector("dialog[open]"))return;
  const {doc,generation,selectedIds,selectedTopics,hiddenIds}=editor,topic=singleTopicSelection();
  const ranges=topic?new Map([[topic.mapId,new Set([topic.topicId])]]):selectedTopics;
  const title=currentBoardTitle()+"-选区";
  const current=()=>!lifetime.signal.aborted&&generation===editor.generation;
  const prepare=async()=>{
    await Promise.all([document.fonts.ready,prepareWriting(doc.theme)]);
    if(!current()||doc!==editor.doc||hiddenIds!==editor.hiddenIds)throw new Error(tr("画板已更新，请重新选择。"));
    const scene=selectionScene(doc,selectedIds,hiddenIds,ranges,projector);
    if(!scene.length)throw new Error(tr("请先选中可见对象。"));
    return scene;
  };
  const render=async()=>{
    const scene=await prepare(),frame=boardPngFrame(groupBounds(scene),1,doc.theme);
    if(format==="png")return scenePng(scene,frame,id=>vault.get(id),false);
    return new Blob([selectionSvg(scene,title,frame,id=>vault.get(id))],{type:"image/svg+xml"});
  };
  try{
    if(action==="copy"){
      if(!allowPrivateCopy())return;
      selectionClipboard.cancel();
      const message=await copySelectionImage(format,render,text=>writePlainClipboard(text,true),nativeWrite);
      if(current())clipboardStatus(message,true);
      return;
    }
    if(format==="png"){
      await openPngDialog("selected");
      return;
    }
    const key=JSON.stringify([selectedIds,Array.from(ranges,([id,range])=>[id,[...range]]),[...hiddenIds]]);
    choosingDesktopFile=true;updateStatus();
    try{
      const svg=await render();
      const bytes=windows?new Uint8Array(await svg.arrayBuffer()):undefined;
      if(!current())return;
      const name=bytes?await exportToDisk(bytes,"svg",title):
        await boardDownloads.download(doc,"svg-selection:"+key,svg.type,exportFileStem(title)+".svg",()=>svg);
      if(name&&current())clipboardStatus(tr("已导出 SVG · ")+name,true);
    }finally{choosingDesktopFile=false;updateStatus();}
  }catch(error){
    if(current())clipboardFailure((action==="copy"?tr("复制"):tr("导出"))+tr("选区失败"),error,true);
  }
}
ui.on("project-export-png","click",()=>openPngDialog("all").catch(error=>{
  if(!lifetime.signal.aborted)showCanvasNotice(tr("导出 PNG 失败 · ")+String(error));
}));

const exportFileStem=(title:string)=>Array.from(title).slice(0,120).join("").replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_").replace(/^[. ]+|[. ]+$/g,"");
async function exportBoardHtmlFile(){
  textOverlay.finishOutside(null);
  if(!canUseMindMapFile()||importsBusy()||root.querySelector("dialog[open]"))return;
  const generation=editor.generation;
  const isCurrent=()=>!lifetime.signal.aborted&&generation===editor.generation;
  choosingDesktopFile=true;savedHint=undefined;updateStatus();
  try{
    const [, {renderBoardHtml}]=await Promise.all([document.fonts.ready,import("./html-export.ts")]);
    if(!isCurrent())return;
    const {doc,hiddenIds}=editor,title=currentBoardTitle(),theme=interfaceTheme;
    const file=(exportFileStem(title)||tr("画板"))+".html",key=JSON.stringify(["html",title,theme,...hiddenIds]);
    const writing=await prepareWriting(doc.theme);
    if(!isCurrent()||editor.doc!==doc)return;
    const content=()=>renderBoardHtml(projector.all(),id=>vault.get(id),title,theme,doc.theme,writing);
    let name:string|null;
    if(windows){
      const bytes=new Uint8Array(await content().arrayBuffer());
      if(!isCurrent())return;
      name=await exportToDisk(bytes,"html",title);
    }else name=await boardDownloads.download(doc,key,"text/html;charset=utf-8",file,content);
    if(name&&isCurrent()){
      savedHint=tr("已导出 HTML · ")+name;
      showCanvasNotice(savedHint);
    }
  }catch(error){if(isCurrent())savedHint=tr("导出 HTML 失败 · ")+(error instanceof Error?error.message:String(error));}
  finally{choosingDesktopFile=false;updateStatus();}
}
async function exportBoardMarkdownFile(){
  if(reopening||closingDesktop||choosingDesktopFile||importsBusy()||saving||ink.drawing)return;
  textOverlay.finishOutside(null);
  if(textOverlay.active)return;
  const {doc,generation}=editor,title=currentBoardTitle();
  const isCurrent=()=>!lifetime.signal.aborted&&generation===editor.generation;
  choosingDesktopFile=true;savedHint=undefined;updateStatus();
  try{
    const stem=exportFileStem(title);
    const file=(stem||tr("画板"))+".md",key=JSON.stringify(["markdown",title]);
    let name:string|null=null;
    const repeat=windows?undefined:boardDownloads.repeat(doc,key,file);
    if(repeat)name=await repeat;
    else{
      const images=vault.capture(doc);
      const {renderBoardMarkdown}=await import("./board-markdown-export.ts");
      const markdown=await renderBoardMarkdown(doc,images,title);
      if(!isCurrent())return;
      if(windows)name=await exportToDisk(new TextEncoder().encode(markdown),"md",title);
      else name=await boardDownloads.download(doc,key,"text/markdown;charset=utf-8",file,()=>markdown);
    }
    if(name&&isCurrent()){
      savedHint=tr("已导出 Markdown · ")+name;
      showCanvasNotice(savedHint);
    }
  }catch(error){if(isCurrent())savedHint=tr("导出 Markdown 失败 · ")+(error instanceof Error?error.message:String(error));}
  finally{choosingDesktopFile=false;updateStatus();}
}

const mindExportFormats=["pdf","svg","pptx"] as const;
for(const format of mindExportFormats)ui.on("mind-export-"+format,"click",()=>void exportMindMapFile(format));
async function exportMindMapFile(format:MindMapExportFormat){
  if(!desktop||importsBusy()||!canUseMindMapFile())return;
  const generation=editor.generation,doc=editor.doc,selected=editor.selectedIds,hidden=editor.hiddenIds;
  const isCurrent=()=>!lifetime.signal.aborted&&generation===editor.generation;
  clearTimeout(noticeTimer);temporaryNotice=undefined;
  choosingDesktopFile=true;savedHint=undefined;updateStatus();
  try{
    const {mindMapExportId,renderMindMapExport}=await import("./mindmap-export.ts");
    const id=mindMapExportId(doc,selected,hidden);
    const {title,bytes}=await renderMindMapExport(doc,id,format,id=>vault.get(id));
    if(!isCurrent())return;
    const mime={pdf:"application/pdf",svg:"image/svg+xml",pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation"}[format];
    const name=windows?await exportToDisk(bytes,format,title):
      await boardDownloads.download(doc,"mind:"+id+":"+format,mime,(exportFileStem(title)||tr("脑图"))+"."+format,()=>new Blob([blobBytes(bytes)],{type:mime}));
    if(name&&isCurrent()){
      savedHint=tr("已导出脑图 · ")+name;
      showCanvasNotice(savedHint);
    }
  }catch(error){if(isCurrent())savedHint=tr("导出脑图失败 · ")+(error instanceof Error?error.message:String(error));}
  finally{choosingDesktopFile=false;updateStatus();}
}

bindPhoneCommands();
function bindPhoneCommands(){
  if(phoneView){
    const workspace=required("workspace");
    const sheet=required<HTMLDialogElement>("phone-menu");
    const menuContent=required("phone-menu-content");
    let overviewScroll=0;
    bindCanvasSwitch(ui,lifetime.signal,"show-android-navigation",visible=>{
      workspace.toggleAttribute("data-navigation-tools",visible);
      if(!visible&&editor.tool==="hand")activateSelectionTool();
      invalidate();
    });
    const syncPhone=()=>{
      if(ui.phone.read()===phoneView.matches)return;
      desktopFileCenter?.close();
      for(const menu of desktopMenus)menu.open=false;
      ui.compactSettings.set(undefined);
      desktop=!phoneView.matches;
      desktopProperties?.clear();
      desktopProperties=desktop?propertyPanel:undefined;
      propertyHost=desktop?mindPanelFields:inspector;
      tables.setDesktop(desktop);
      formatBar.inspectorOpen=false;
      formatBar.close();
      present(()=>ui.phone.set(phoneView.matches));
      topControls=root.querySelectorAll<HTMLElement>(topSelector);
      bottomControls=root.querySelectorAll<HTMLElement>(bottomSelector);
      syncFormatBarMode();updateSelectionControls();syncMindPanel();updateChrome();updateStatus();
      // A tablet keyboard can cross the phone height breakpoint during a search.
      if(sheet.open&&ui.androidMenuPage.read()==="menu")sheet.close();
      if(creationOpen())setCreationTools(false);
      invalidate();
    };
    syncPhone();
    listen(phoneView,"change",syncPhone);
    function showPhoneMenu(mode:"menu"|"settings"){
      if(sheet.open||reopening||root.querySelector("dialog[open]"))return;
      textOverlay.finishOutside(null);
      if(textOverlay.active)return;
      dismissArrange();setCreationTools(false);formatBar.close();
      sheet.dataset.page="menu";
      sheet.setAttribute("aria-label",tr("菜单"));
      present(()=>{
        ui.androidMenuPage.set(mode);
        ui.patch("phone-object-actions",{hidden:!(editor.selectedIds.length||mind.selected)});
        ui.patch("phone-copy",{disabled:!editor.selectedIds.length});
      });
      sheet.showModal();
      menuContent.scrollTop=0;
      required("phone-menu-close").focus({preventScroll:true});
    }
    bindMenuTap(required("phone-menu-open"),"#phone-menu-open");
    ui.on("phone-menu-open","click",()=>showPhoneMenu("menu"));
    ui.on("phone-menu-settings","click",()=>{overviewScroll=menuContent.scrollTop;sheet.close();openSettings();});
    openPhoneSettings=()=>{ui.settingsPage.set("appearance");showPhoneMenu("settings");};
    const returnFromSettings=()=>{
      if(ui.androidMenuPage.read()!=="settings")return false;
      present(()=>{ui.androidMenuPage.set("menu");ui.settingsPage.set(undefined);});
      menuContent.scrollTop=overviewScroll;
      required("phone-menu-settings").focus({preventScroll:true});
      return true;
    };
    ui.on("phone-menu-close","click",()=>{if(!returnFromSettings())sheet.close();});
    listen(sheet,"cancel",event=>{if(!event.defaultPrevented&&returnFromSettings())event.preventDefault();});
    ui.on("phone-object-actions","click",()=>{
      const anchor={x:0,y:window.innerHeight};
      if(mind.selected&&openTopicMenu(mind.selected,anchor,"control"))return;
      const id=editor.selectedIds[0];
      if(id)openArrange(id,anchor,canvas,undefined,"control");
    });
    ui.on("phone-copy","click",()=>{
      canvas.focus({preventScroll:true});
      void desktopClipboard("copy");
    });
    ui.on("phone-paste","click",()=>{
      canvas.focus({preventScroll:true});
      void desktopClipboard("paste");
    });
    listen(sheet,"click",event=>{
      if(event.target!==sheet)return;
      const area=sheet.getBoundingClientRect();
      if(event.clientX<area.left||event.clientX>=area.right||event.clientY<area.top||event.clientY>=area.bottom)sheet.close();
    });

    const androidWindow=window as Window&{__MGCANVAS_ANDROID_BACK__?:()=>boolean};
    const handleBack=()=>{
      if(workspaceRoot.inert&&saving)return true;
      if(boardFind?.active){boardFind.cancel();return true;}
      if(ink.drawing){applyInkActions(ink.interrupt());return true;}
      const dialog=[...root.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
      if(dialog){
        if(dialog.dispatchEvent(new Event("cancel",{cancelable:true})))dialog.close();
        return true;
      }
      const popup=root.querySelector<HTMLElement>(":is(#desktop-announcement,#quick-settings)"+openPopover);
      if(popup){hidePopup(popup);return true;}
      if(!arrangeMenu.hidden){
        if(arrangeSubmenuTrigger)dismissArrangeSubmenu(true);else dismissArrange(true);
        return true;
      }
      const note=activeNote();
      if(note){note.finish("save");return true;}
      if(dayEditor.active){dayEditor.finish(true,true);return true;}
      if(tableOptions.matches(openPopover)){hidePopup(tableOptions);return true;}
      if(creationOpen()){setCreationTools(false,true);return true;}
      if(stickers.cancel())return true;
      if(hasContact()){interruptCanvas(false);return true;}
      if(tableTool){activateSelectionTool();return true;}
      if(multiSelect){activateSelectionTool();return true;}
      if(paths.mode){cancelPathStep();return true;}
      if(flow.pending){flow.cancel();updateChrome();invalidate();return true;}
      if(panel){dismissCanvasPanel();return true;}
      if(textOverlay.active){textOverlay.finishOutside(null);return true;}
      if(outlineEditor.active){outlineEditor.back();return true;}
      const disclosure=[...headerPopovers].find(node=>(node.parentElement as HTMLDetailsElement).open)?.parentElement as HTMLDetailsElement|undefined;
      if(disclosure){disclosure.open=false;return true;}
      return false;
    };
    androidWindow.__MGCANVAS_ANDROID_BACK__=handleBack;
    lifetime.signal.addEventListener("abort",()=>{
      if(androidWindow.__MGCANVAS_ANDROID_BACK__===handleBack)delete androidWindow.__MGCANVAS_ANDROID_BACK__;
    },{once:true});
  }
}

function canSearchBoard(){
  return !canvasBlockers().length&&!outlineEditor.active&&!desktopFileCenter?.open&&!hasContact()&&!space&&
    !summaries.picking&&!summaries.pointer&&!document.querySelector("dialog[open]")&&!workspaceRoot.hasAttribute("data-layout-editing");
}
function searchBookmark(){
  const restore=editor.selectionBookmark(),summary=summaries.bookmark(),tool=editor.tool;
  const topic=mind.selected,exact=!!mind.revealed,createMind=mind.armed,waypoint=flow.selectedWaypoint;
  const range=tables.range,axis=tables.axis,gantt=ganttSelection.current,sticker=stickers.armed;
  const inkMode=inkArmed,text=textArmed,kind=tableTool??cardArmed??(sectionArmed?"section":undefined),multi=multiSelect;
  const mode=flow.paletteTool??flow.mode,shape=flow.prototypeShape,settings=flow.options;
  return ()=>{
    activateSelectionTool();ganttSelection.clear();
    if(tables.range)tables.select();
    if(inkMode)setInkMode(true);
    else if(text)armText(true,kind);
    else if(mode){setFlowMode(mode,shape);flow.configure(settings);}
    else if(createMind)mind.armCreate(true);
    else if(sticker)stickers.setArmed(sticker);
    else if(tool==="hand")editor.setTool(tool);
    multiSelect=multi;
    if(!restore())return;
    if(topic)mind.focus(topic.mapId,topic.topicId,exact);
    if(range)tables.select(range,axis);
    if(gantt&&editor.selection)ganttSelection.pick(editor.selection,gantt.id);
    if(waypoint)flow.selectWaypoint(waypoint.line.id,waypoint.index);
    summary();updateSelectionControls();updateChrome();invalidate();
  };
}
function selectSearchHit(hit?:SearchHit){
  activateSelectionTool();ganttSelection.clear();
  if(tables.range)tables.select();
  editor.selectObjects([]);
  if(hit?.summaryId)summaries.focusSummary(hit.id,hit.summaryId);
  else if(hit?.topicId)mind.focus(hit.id,hit.topicId,true);
  else if(hit){
    editor.select(hit.id);
    if(hit.kind==="cell"&&hit.row!==undefined&&hit.col!==undefined)tables.select(cellRange({row:hit.row,col:hit.col}));
  }
  updateSelectionControls();updateChrome();invalidate();
}
bindWorkbenchCommands();
function bindWorkbenchCommands(){
    boardFind=boardSearch({
      editor,ui,viewport,canvas,local,signal:lifetime.signal,invalidate,ready:canSearchBoard,
      prepare:()=>{if(compactPanels?.matches)dismissCanvasPanel();dismissArrange();hoverPoint=undefined;},
      cancelZoom:()=>zoomMotion.cancel(),area:()=>overlayViewport(viewport.getBoundingClientRect()),
      bars:()=>canvasViewport().occlusions??[],updateScene,hit:targetAt,group:id=>projector.group(id,scenePatch),
      visible:(bounds=visibleWorld(editor.camera))=>projector.query(bounds,scenePatch),displayed:()=>mind.revealed,
      mask:()=>interactionMask,bookmark:searchBookmark,select:selectSearchHit,
    });
    ui.on("board-find","click",()=>boardFind?.open());
    if(__DESKTOP_LAYOUT__&&windows){
      pins=desktopPins({
        editor,signal:lifetime.signal,external:externalFiles,vault:()=>vault,query:bounds=>projector.query(bounds),
        configure:layer=>{
          layer.setDrawingTheme(editor.doc.theme);layer.setTheme(activeTheme);
          layer.setBackground(ui.canvasBackground.read(),ui.canvasSurface.read()?.surface);
        },
        dark:()=>interfaceTheme==="dark",title:currentBoardTitle,brush:()=>inkTools.brush(),
        ready:()=>!lockControlsBusy()&&!textOverlay.active&&!outlineEditor.active&&!closingDesktop&&!securityBusy&&
          !desktopEncrypted&&!desktopDiskState&&!root.querySelector("dialog[open]"),
        focus:bounds=>{if(!lockControlsBusy()){zoomMotion.cancel();editor.setCamera(fitCanvas([],canvasViewport(true),bounds));}},
        notice:showCanvasNotice,refresh:()=>pinPicker?.refresh(),
      });
      pinPicker=desktopPinPicker({...pins,root,canvas,signal:lifetime.signal,
        needsSave:()=>!desktopFileId&&!desktopEncrypted,
        async create(region,mode,side,display){
          const generation=editor.generation;
          if(!desktopEncrypted&&!desktopFileId&&!await saveToProjectFile("choose"))
            throw new Error(desktopSaveError||tr("请先保存画板，再固定到桌面。"));
          if(lifetime.signal.aborted||editor.generation!==generation)throw new Error(tr("画板已切换。"));
          await pins!.create(region,mode,side,display);
        },
        camera:()=>{zoomMotion.cancel();return editor.camera;},generation:()=>editor.generation,
        selection:()=>projector.selectedBounds(editor.selectedIds,displayPatch()),
      });
      ui.on("desktop-pins","click",()=>pinPicker?.open());
    }
    const fileActions=new Set(["open-project","android-pick","save","desktop-save-as","board-security","board-versions","project-open","project-export","project-export-editable","project-export-markdown","reopen-local","desktop-legacy-open",
      "desktop-pins","project-export-png","project-export-html","project-print","mind-import-file",...mindExportFormats.map(format=>"mind-export-"+format)]);
    const actions=new Set([...fileActions,"tool-image","project-new","practice-start","desktop-settings-open","desktop-drafts-open","desktop-share","view-options","fit","zoom-in","zoom-out","zoom-reset","undo","redo","window-close"]);
    function workbenchCommandBlocked(action:string):boolean{
      if(webJoin&&webGuestBlocked(action))return true;
      if(securityBusy||document.querySelector("dialog.board-security[open]"))return true;
      if(ui.pngSource.read()||root.querySelector("#mind-timeline-dialog[open]"))return true;
      if(!actions.has(action)||reopening||closingDesktop)return true;
      return desktop&&!!root.querySelector("dialog[open]:not(#desktop-file-center)");
    }
    function workbenchControlId(action:string){
      if(action==="open-project")return desktopFiles?"desktop-open":"project-open";
      if(action==="reopen-local")return mac?"desktop-legacy-open":"open";
      return action;
    }
    function runWorkbenchCommand(action:string,event?:Event){
      if(workbenchCommandBlocked(action))return;
      if(fileActions.has(action)&&!(desktopFiles&&action==="open-project")){
        textOverlay.finishOutside(null);
        if(textOverlay.active)return;
      }
      const id=workbenchControlId(action);
      if(ui.control(id).read().disabled)return;
      desktopFileCenter?.close();
      if(action==="window-close"){if(desktopFiles)void requestDesktopClose();return;}
      if(action==="view-options"){openSettings();return;}
      if(action==="undo"||action==="redo"){
        const active=document.activeElement;
        if(textOverlay.active||!mindHistoryControl(active)&&ignoreShortcut(active))return;
        if(outlineEditor.active){outlineEditor.history(action==="redo");return;}
      }
      ui.dispatch(id,"click",event??new Event("click"));
    }
    if(nativeWorkspace)listen(window,"mgcanvas-menu",event=>runWorkbenchCommand(event.detail));
    if(desktopFileCenter){
      const fileCenter=desktopFileCenter;
      let fileCenterTrigger:HTMLElement|undefined;
      function toggleFileCenter(trigger:HTMLElement,page:DesktopFilePage){
        if(webJoin)return;
        if(fileCenter.open){fileCenter.close();return;}
        if(reopening||closingDesktop||lockControlsBusy()||root.querySelector("dialog[open]"))return;
        textOverlay.finishOutside(null);
        if(textOverlay.active)return;
        dismissArrange(false);
        for(const popover of headerPopovers)(popover.parentElement as HTMLDetailsElement).open=false;
        present(()=>ui.desktopFilePage.set(page));
        fileCenterTrigger=trigger;
        fileCenter.show();
        viewport.inert=true;animations.suspend();
        required("desktop-file-return").focus({preventScroll:true});
        required("desktop-file-content").scrollTo(0,0);
        if(desktopFiles){syncDesktopProjectSettings();void refreshDesktopDrafts();}
      }
      listen(fileCenter,"close",()=>{
        if(fileCenter.open)return;
        viewport.inert=false;
        if(vault.hasAnimations)invalidate();
        if(document.activeElement===document.body)fileCenterTrigger?.focus({preventScroll:true});
      });
      cleanups.push(()=>{fileCenter.close();viewport.inert=false;});
      if(android)for(const id of ["desktop-start","desktop-file","desktop-export"])bindMenuTap(required(id),"#"+id);
      for(const id of ["desktop-start","desktop-file"])ui.on(id,"click",()=>toggleFileCenter(required(id),"start"));
      ui.on("desktop-export","click",event=>lite()?runWorkbenchCommand("project-export-png",event):toggleFileCenter(required("desktop-export"),"export"));
      if(desktopFiles)ui.on("desktop-recent-project","click",event=>{
        const path=event.target instanceof Element&&event.target.closest<HTMLElement>("[data-recent-project]")?.dataset.recentProject;
        if(!path||ui.control("desktop-open").read().disabled)return;
        desktopFileCenter.close();void chooseDesktopProject(false,path);
      });
      for(const action of actions)ui.on("workbench-command-"+action,"click",event=>runWorkbenchCommand(action,event));
      listen(window,"keydown",event=>{
        if(!event.defaultPrevented&&event.key==="Escape"&&!event.ctrlKey&&!event.shiftKey&&!event.altKey&&!event.metaKey&&
          fileCenter.open&&!event.isComposing&&event.keyCode!==229&&!root.querySelector("dialog[open]:not(#desktop-file-center)")){
          event.preventDefault();fileCenter.close();
        }
      });
    }
}

const inspectorBlocker=watchInspector(inspector,lifetime.signal);
const mindPanelBlocker=watchInspector(mindPanelFields,lifetime.signal);
function editingMindOrTask(){
  return mindDraft||outlineDialog.open||timelineDialog.open||ganttDialog.open||ui.chartTask.read()||chartEditor.active||taskLinks.inspector.dialog.open||taskLinks.dragging||taskLinks.pick.active;
}
function canvasBlockers(){
  const reasons:BlockReason[]=[];
  if(securityBusy||document.querySelector("dialog.board-security[open]"))reasons.push("SAVING");
  if(notesDialog.open||activeNote())reasons.push("ELEMENT_NOTE_DIALOG");
  if(reopening)reasons.push("REOPENING");
  if(saving||closingDesktop)reasons.push("SAVING");
  if(importsBusy())reasons.push("IMPORTING");
  if(editor.busy||flow.pointer||mind.pointer||paths.pointer||textPointer||outlineEditor.dragging)reasons.push("POINTER_GESTURE");
  if(ink.drawing)reasons.push("INK_STROKE");
  if(flow.working)reasons.push("FLOW_EDIT");
  if(paths.mode)reasons.push(paths.points.length||paths.preview?"PATH_DRAFT":"PATH_TOOL");
  if(textOverlay.active||dayEditor.active||document.activeElement?.id==="desktop-filename")reasons.push("TEXT_EDITOR");
  if(editingMindOrTask())reasons.push("MIND_TOPIC_DRAFT");
  if(editor.preview)reasons.push("PROPERTY_PREVIEW");
  const inspectorReason=inspectorBlocker()??mindPanelBlocker();
  if(inspectorReason)reasons.push(inspectorReason);
  return reasons;
}
function projectOpenBlockers(){
  return canvasBlockers().filter(reason=>reason!=="TEXT_EDITOR"&&
    (reason!=="MIND_TOPIC_DRAFT"||!textOverlay.active||outlineDialog.open));
}
function desktopRefreshBlocked(){return reopening||saving||closingDesktop||choosingDesktopFile;}
async function refreshDesktopProject(fileId:string,active:()=>boolean){
  if(desktopRefreshBlocked())return;
  const generation=editor.generation,revision=editor.history.revision;
  const bound=()=>!lifetime.signal.aborted&&desktopFileId===fileId&&editor.generation===generation;
  const available=()=>active()&&bound()&&!desktopRefreshBlocked();
  const canApply=()=>available()&&revision===editor.history.revision&&!hasUnsavedDesktopContent()&&
    !desktopAutosave?.writing&&arrangeMenu.hidden&&!canvasBlockers().length&&!root.querySelector("dialog[open]");
  function report(state:typeof desktopDiskState){
    if(desktopDiskState===state)return;
    if(state!=="deleted")deletedProjectDialog?.close("cancel");
    desktopDiskState=state;updateStatus();
  }
  function reportDeletion(){
    // Defer while typing or dragging, but a dirty board still needs a choice.
    if(desktopDiskState==="deleted"||!deletedProjectDialog||!arrangeMenu.hidden||
      canvasBlockers().some(reason=>reason!=="PATH_TOOL")||root.querySelector("dialog[open]"))return;
    rejectedDesktopRevision=undefined;
    report("deleted");
    // Continue probing so a restored file dismisses the question, without
    // asking again on every retry while the same path is missing.
    void chooseDialog(deletedProjectDialog,lifetime.signal).then(choice=>{
      if(choice==="close"&&available()&&desktopDiskState==="deleted")void requestDesktopClose();
    });
  }
  let update:Awaited<ReturnType<typeof desktopProjectUpdate>>;
  try{update=await desktopProjectUpdate(fileId,{kind:"probe",read:canApply(),rejected:rejectedDesktopRevision});}
  catch{if(available())report("unavailable");return;}
  if(!available()||!update)return;
  if(update.kind==="deleted"){reportDeletion();return;}
  if(update.kind==="current"){rejectedDesktopRevision=undefined;report(undefined);return update.watch;}
  if(update.kind==="invalid"||update.revision===rejectedDesktopRevision){
    rejectedDesktopRevision=update.revision;report("invalid");return;
  }
  if(!canApply()||!update.hasData){report("changed");return;}

  const superseded=Symbol("external update superseded");
  let project:OpenProjectPackage,projection:SceneProjection|undefined,assets:AssetVault,data:Blob;
  const previews=createImageCache();
  try{
    data=await readDesktopProjectData(fileId,update.revision);
    if(!canApply())throw superseded;
    project=await readProjectForOpen(data,lifetime.signal);
    if(project.recoveredVersion!==undefined)throw new Error("Damaged external version");
    projection=await prepareProjectView(project,()=>{if(!canApply())throw superseded;},previews);
    if(!canApply())throw superseded;
    assets=AssetVault.takeProjectAssets(project.assets);
  }catch(error){
    previews.reset();
    if(error!==superseded&&canApply()){rejectedDesktopRevision=update.revision;report("invalid");}
    return;
  }

  const workspace=required("workspace"),focused=document.activeElement;
  // Pause mutations only while the native side compares the validated candidate with the disk.
  reopening=true;workspace.inert=true;
  try{
    const accepted=await desktopProjectUpdate(fileId,{kind:"accept",revision:update.revision}).catch(()=>undefined);
    if(!bound())return;
    if(!accepted){if(active())report(accepted===null?"changed":"unavailable");return;}
    adopt(project,true,{title:project.title,fileName:projectNames.fileName},undefined,fileId,undefined,()=>{
      imageCache=previews;
      openingProjection=projection;
      editor.openValidated(project.document,true);
    },assets);
    archiveBase=data;desktopPublished=data;
    savedHint=tr("已同步外部修改");showCanvasNotice(savedHint);
    return accepted.kind==="current"&&accepted.watch;
  }finally{
    if(imageCache!==previews)previews.reset();
    workspace.inert=false;reopening=false;
    if(!lifetime.signal.aborted&&document.hasFocus()&&focused instanceof HTMLElement&&focused.isConnected)focused.focus({preventScroll:true});
    desktopAutosave?.schedule();updateStatus();
  }
}
let localCommands:ReturnType<typeof createLiveCommands>|undefined,commandGeneration:symbol|undefined;
function currentLocalCommands(){
  if(!localCommands||commandGeneration!==editor.generation){
    commandGeneration=editor.generation;
    localCommands=createLiveCommands({editor,vault,capture:projectSnapshot,names:projectNames,encoding:projectEncoding,epoch:allocateId("page"),busy:canvasBlockers,focusedTopic:()=>mind.selected});
  }
  return localCommands;
}
const canvasTools=createCanvasTools({editor,vault:()=>vault,scene:projector,focusedTopic:()=>mind.selected,
  runtime:ids=>readRuntime?.(ids)??[],
  display:{canvas,animations,files:filesOnCanvas,theme:()=>activeTheme,transitioning:()=>motion.active||zoomMotion.active||cameraSettle!==undefined||sharpenNext,
    controls:(target,x,y,scale)=>{
      if(!nativeFaces.size)return;
      // HTML controls sit above the bitmap. Reuse the board's vector representation.
      // No DOM capture, menus or uncommitted text from a focused input.
      const preview=scriptedFrame?{objects:scriptedFrame.objects}:undefined;
      const groups=projectGeometry(editor.doc,preview,[...nativeFaces],editor.hiddenIds);
      const overlay=new CanvasView(target),{zoom,offset}=editor.camera;
      overlay.size(target.width,target.height,1);
      overlay.setTheme(activeTheme);
      overlay.setDrawingTheme(editor.doc.theme);
      overlay.draw(groups,{zoom:zoom*scale,offset:{x:(offset.x-x)*scale,y:(offset.y-y)*scale}},
        [],undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,{append:true});
    }},
  boardTitle:currentBoardTitle,
  size:action=>{
    // A tool can navigate immediately after a CSS resize, before ResizeObserver runs.
    if(action||fitPending)size();
    return canvasViewport(action==="view");
  },
  live:()=>{
    if(desktopEncrypted||securityBusy)reject("BUSY",tr("加密画板已限制共享、脚本和外部工具访问。"));
    if(bridgePage)return liveCommands??reject("BUSY","The authorized page has not finished opening");
    return currentLocalCommands();
  }});
openEmbeddedBoard();
function openEmbeddedBoard(){
  if(portable){
    adopt(portable.initial,true);
    portable.bind({fit,zoomAt:(p,factor)=>editor.zoomAt(p,factor),pan:delta=>editor.pan(delta)},lifetime.signal);
    obsidian?.bind({
      editor,get vault(){return vault;},capture:projectSnapshot,title:currentBoardTitle,topic:singleTopicSelection,status:clipboardStatus,
      replacePreview(project){
        if(!obsidian.preview)return;
        adopt(project,true);
        fit();
      },
      editing:()=>!!(textOverlay.active||activeNote()||dayEditor.active||ink.drawing),
      focusObject(id){
        if(!objectById(editor.doc,id)||editor.busy||editor.isHidden(id)||textOverlay.active||ink.drawing)return false;
        size();updateScene();
        const group=projector.group(id,scenePatch);
        if(!group)return false;
        zoomMotion.cancel();
        if(!obsidian.preview&&!editor.selectDirect(id))editor.select(id);
        editor.setCamera(fitCanvas([group],canvasViewport(true)));
        invalidate();
        return true;
      },
      rename:title=>{projectNames={...projectNames,title};updateProjectHeading();portable.setTitle(title);},
      theme:(dark,preference)=>{obsidianDark=dark;themePreference=preference??"system";updateTheme();},
      flush(){
        const note=activeNote();
        if(textOverlay.inComposition||!dayEditor.finish()||!chartEditor.finish()||note&&!note.finish("save",false))
          throw new Error(tr("请先完成正在输入的文字。"));
        textOverlay.finishOutside(null);
        if(textOverlay.active)throw new Error(tr("请先完成正在输入的文字。"));
        checkpointClocks();
      },
      async note(text,x,y,excerpt,media){
        activateSelectionTool();
        const bounds=canvas.getBoundingClientRect();
        const at=screenToWorld({x:x-bounds.left,y:y-bounds.top},editor.camera);
        if(media){
          const card=newCard("markdown",at,media.source+"\n\n> "+text);
          const files=media.files.map(({path,name,data})=>({path,name,bytes:new Uint8Array(data)}));
          const {generation}=editor;
          const committed=await largeImports.run(()=>generation===editor.generation&&!reopening&&!closingDesktop,
            ()=>commitResources(editor,vault,card,files,generation));
          if(committed===undefined)return;
          if(!committed)throw new Error("当前画板暂时无法插入笔记。");
          canvas.focus({preventScroll:true});return;
        }
        const card=obsidian.noteCard(text,at,excerpt);
        if(!editor.commitEdit({label:"拖入笔记",patches:[{op:"putObject",value:card}]},editor.generation,[card.id]))
          throw new Error("当前画板暂时无法插入笔记。");
        canvas.focus({preventScroll:true});
      },
      dropText(text,x,y){
        const bounds=canvas.getBoundingClientRect();
        dropCanvasText(text,screenToWorld({x:x-bounds.left,y:y-bounds.top},editor.camera));
      },
      file(file,x,y){
        activateSelectionTool();
        const bounds=canvas.getBoundingClientRect();
        importCanvasFiles([file],screenToWorld({x:x-bounds.left,y:y-bounds.top},editor.camera),"fit");
        canvas.focus({preventScroll:true});
      },
    },lifetime.signal);
  }else if(embeddedProject)adopt(readRecoverableJson(embeddedProject),false);
}
startWorkspaceServices();
function startWorkspaceServices(){
  if(!bridgePage){
    layoutController?.connect();
    const ready=startBrowserWorkspace().finally(()=>{if(lifetime.signal.aborted)return;updateStatus();if(!obsidian)void exposeCanvasTools(window,document,canvasTools,lifetime.signal);});
    if(android)void ready.then(watchAndroidDocuments);
    if(desktopFiles||android||webJoin){
      type OpenPanel=(invited:boolean)=>Promise<void>;
      let panel:Promise<OpenPanel|undefined>|undefined;
      async function openSharing(invited=false){
        if(desktopEncrypted||securityBusy){showCanvasNotice(tr("加密画板已限制共享、脚本和外部工具访问。"));return;}
        try{
          if(__DESKTOP_SHARING__)panel??=import("./desktop-sharing.ts").then(({attachSharing,sketch})=>{
            if(lifetime.signal.aborted)return;
            return attachSharing({
              ui,editor,canvas,webJoin,files:filesOnCanvas,viewport:hosts.viewport,signal:lifetime.signal,vault:()=>vault,boardCamera,
              setReadOnly(value){
                workspaceRoot.toggleAttribute("data-share-read-only",value);
                if(editor.readOnly===value)return;
                // Block commits before dismissing editors: blur handlers may try to submit a draft.
                editor.setReadOnly(value);
                if(!value)return;
                interruptCanvas(true);resetInspectorForCanvas();
                pictureImports.cancel();largeImports.cancel();pictureBackpressure=false;
                textOverlay.close();activeNote()?.finish("cancel",false);
                dayEditor.reset();chartEditor.cancel();taskLinks.reset();
                notesDialog.close();outlineDialog.close();timelineDialog.close();ganttDialog.close();ui.chartTask.set(undefined);
                formatBar.close();stickers.dismiss();paths.cancel();flow.cancel();dismissArrange();
                if(creationOpen())setCreationTools(false);
                outlineEditor.close();activateSelectionTool();editor.select();
                if(!root.querySelector("dialog[open]"))canvas.focus({preventScroll:true});
              },
              blocked:()=>storageRead==="checking"||choosingDesktopFile||canvasBlockers().some(reason=>reason!=="PATH_TOOL"),
              blank:()=>!desktopFileId&&!desktopChanged&&!editor.history.revision&&!editor.doc.order.length,
              copyLink:nativeWrite?writeNativeText:link=>navigator.clipboard.writeText(link),
              saveBeforeJoin:()=>keepAndroidBoard(),
              adopt(project){
                adopt(project,true,{title:tr("共享画板")});
                if(android){recovery?.changed();recovery?.flush();}
                else chooseFirstPath=true;
              },
              preview(at,pressed){
                const patch=displayPatch(),ids=editor.preview?.ids??editor.selectedIds;
                const boxes=editor.marquee?[editor.marquee]:ids.slice(0,16).flatMap(id=>{
                  const bounds=projector.group(id,patch)?.bounds;
                  return bounds?[bounds]:[];
                });
                const stroke=flow.working?flow.decor({width,height}).draft?.slice(0,192)??[]:sketch(ink.draft);
                const action=stroke.length||flow.working?"draw":textOverlay.active?"write":editor.preview?"move":pressed?"press":"select";
                return {at,boxes,stroke,action};
              },
            });
          }).catch(error=>{panel=undefined;throw error;});
          const open=await panel;
          if(open&&!lifetime.signal.aborted)await open(invited);
        }catch{
          if(!lifetime.signal.aborted)showCanvasNotice(tr("共享面板打开失败，请重试。"));
        }
      }
      ui.on("desktop-share","click",()=>void openSharing());
      if(webJoin)void ready.then(()=>openSharing(true));
      if(android)ui.on("phone-menu-share","click",()=>{
        required<HTMLDialogElement>("phone-menu").close();
        void openSharing();
      });

      if(mac){
        let requested=false;
        function collectProjects(){
          if(requested)return;
          requested=true;
          void ready.then(async()=>{
            while(!lifetime.signal.aborted&&!closingDesktop&&(choosingDesktopFile||reopening||saving||importsBusy()))
              await new Promise(resolve=>setTimeout(resolve,100));
            requested=false;
            if(lifetime.signal.aborted||closingDesktop)return;
            if(await chooseDesktopProject(false,undefined,true)==="invitation"&&!lifetime.signal.aborted)await openSharing(true);
          });
        }
        listen(window,"mgcanvas-open-request",collectProjects);
        collectProjects();
      }
      if((desktopFiles||android)&&!webJoin&&embeddedProject===undefined&&!portable&&!document.querySelector("script[data-mgcanvas-editor]")){
        if(windows)listen(window,"mgcanvas-update-abort",event=>releaseUpdate(event.detail));
        void ready.then(()=>{
          if(!lifetime.signal.aborted)startSoftwareUpdate(lifetime.signal,()=>!ui.onboarding.read()&&
            !desktopCloseBlocked(true)&&!canvasBlockers().length&&!workspaceRoot.inert,
            mac?{platform:"mac",dirty:updateDirty,prepare:prepareMacUpdate}:
            android?{platform:"android",dirty:()=>editor.dirty,prepare:prepareAndroidUpdate}:undefined);
        },()=>{});
      }
      const board=()=>{
        if(desktopEncrypted)return null;
        const {revision}=currentLocalCommands().status();
        return {boardId:editor.doc.id,sessionId:revision.slice(0,revision.lastIndexOf(".")),revision,title:currentBoardTitle().slice(0,160)};
      };
      if(windows)void ready.then(()=>{
        if(lifetime.signal.aborted)return;
        announceBoard=publishDesktopBoard(board,lifetime.signal);
      },()=>{});
      if(desktopFiles)attachDesktopBridge({signal:lifetime.signal,ready,tools:canvasTools,board,updateDirty,updateExit:windows?prepareForUpdate:undefined,invitation:()=>openSharing(true),open:openDesktopProject,snapshot:async()=>{
        if(desktopEncrypted||securityBusy)return {ok:false,code:"BUSY",message:tr("加密画板已限制共享、脚本和外部工具访问。")};
        const {revision}=currentLocalCommands().status(),names=projectNames;
        const encoded=await desktopProjectWire(projectSnapshot(),vault,names,lifetime.signal);
        return {ok:true,encoded,revision,...(names.fileName?{fileName:names.fileName}:{})};
      }});
    }
  }
  if(bridgePage){
    document.body.inert=true;
    cleanups.push(()=>{document.body.inert=false;});
    void attachBridge({
      editor,tools:canvasTools,capture:projectSnapshot,signal:lifetime.signal,vault:()=>vault,open:(project,saved)=>adopt(project,saved),focusedTopic:()=>mind.selected,busy:canvasBlockers,
      hint:value=>{savedHint=value;updateStatus();},
    }).then(connected=>{
      if(lifetime.signal.aborted)return;
      liveCommands=connected;document.body.inert=false;updateStatus();void exposeCanvasTools(window,document,canvasTools,lifetime.signal);
    }).catch(error=>{if(lifetime.signal.aborted)return;savedHint=tr("桥接连接失败：")+error.message;updateStatus();});
  }
}
mounted=true;
return ()=>{
  outlineEditor.cancelDrag();
  if(recovery)checkpointClocks();
  recovery?.dispose();
  original?.dispose();
  desktopAutosave?.dispose();
  boardDownloads.dispose();
  pictureImports.cancel();largeImports.cancel();
  calculatorSelection.clear();canvasCodeCopies.dispose();animations.dispose();
  if(timers){timers.dispose();hosts.setTimerState(undefined);}
  elementNoteBubbles.dispose();
  lifetime.abort();
  for(const dispose of cleanups.reverse())dispose();
  mounted=false;
  clearTimeout(cameraSettle);clearTimeout(cameraTrim);previewWarmup.dispose();setFrameDebug(false);
  filesOnCanvas.clear();imageCache.reset();cameraRaster.clear();clearInteractionRaster();motion.clear();
  releaseProperties();
  ui.mindOutline.set(undefined);
  ui.reset();
};
}
