import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import {
  safeUrlTransform,
  sanitizeSchema,
} from "@/lib/markdown/sanitize-schema";
import { mentionUserId } from "@/lib/notifications/mentions";
import { cn } from "@/lib/utils";

const components: Components = {
  // `node` is the hast element; it must not reach the DOM.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  a: ({ node, href, children, ...props }) =>
    mentionUserId(href) ? (
      // [@Name](#mention-<uuid>): a chip, not a link.
      <span
        className="rounded bg-primary/10 px-1 font-medium text-primary"
        data-mention={mentionUserId(href)}
      >
        {children}
      </span>
    ) : (
      <a
        {...props}
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
      >
        {children}
      </a>
    ),
};

/** Sanitized GitHub-flavored Markdown (SEC-6). No rehype-raw, so HTML is inert. */
export function Markdown({
  source,
  className,
}: {
  source: string;
  className?: string;
}) {
  return (
    <div className={cn("markdown text-sm leading-relaxed", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeSanitize, sanitizeSchema]]}
        urlTransform={safeUrlTransform}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
