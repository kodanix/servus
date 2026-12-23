import {
  AudioLines,
  AppWindow,
  Brain,
  Calculator,
  CircleHelp,
  CloudSun,
  Download,
  FilePen,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  ImagePlus,
  Library,
  Presentation,
  Search,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { t } from "../i18n";
import { toolLabel } from "./tool-labels";

type Step = { icon: LucideIcon; doing: string; done: string; detail?: string };
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** What the assistant is doing, said the way a person would say it. */
export function toolStep(tool: string, args: Record<string, unknown>): Step {
  const step = (
    icon: LucideIcon,
    doing: string,
    done: string,
    detail?: unknown,
  ): Step => ({ icon, doing, done, detail: text(detail) });
  switch (tool) {
    case "web_search":
      return step(
        Search,
        t("Searching the web"),
        t("Searched the web"),
        args.query,
      );
    case "web_read":
      return step(Globe, t("Reading a page"), t("Read a page"), args.url);
    case "weather":
      return step(
        CloudSun,
        t("Checking the weather"),
        t("Checked the weather"),
        args.place,
      );
    case "download_model":
      return step(Download, t("Getting a model"), t("Got a model"), args.what);
    case "create_image":
      return step(ImagePlus, t("Making a picture"), t("Made a picture"));
    case "create_spreadsheet":
      return step(
        FileSpreadsheet,
        t("Making a table"),
        t("Made a table"),
        args.name,
      );
    case "edit_spreadsheet":
      return step(
        FilePen,
        t("Changing the table"),
        t("Changed the table"),
        args.name,
      );
    case "create_document":
      return step(
        FileText,
        t("Writing a document"),
        t("Wrote a document"),
        args.name,
      );
    case "create_speech":
      return step(
        AudioLines,
        t("Reading the text aloud"),
        t("Read the text aloud"),
        args.name,
      );
    case "create_presentation":
      return step(
        Presentation,
        t("Making a presentation"),
        t("Made a presentation"),
        args.name,
      );
    case "read_file":
      return step(FileText, t("Reading a file"), t("Read a file"), args.name);
    case "calculate":
      return step(
        Calculator,
        t("Calculating"),
        t("Calculated"),
        args.expression,
      );
    case "list_library":
      return step(
        Library,
        t("Looking at your things"),
        t("Looked at your things"),
      );
    case "computer_files":
      return step(
        FolderOpen,
        t("Working in a folder"),
        t("Worked in a folder"),
        args.path,
      );
    case "remember":
      return step(Brain, t("Remembering"), t("Will remember"), args.fact);
    case "servus_help":
      return step(
        CircleHelp,
        t("Checking how Servus works"),
        t("Checked how Servus works"),
      );
    case "more_tools":
    case "discover_tools":
      return step(
        Wrench,
        t("Looking for the right tool"),
        t("Found the right tool"),
      );
    default:
      return step(AppWindow, toolLabel(tool), toolLabel(tool));
  }
}
