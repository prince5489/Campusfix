import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/api";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-limefix text-primary-dark hover:bg-[#aff12b]",
        secondary: "border border-[#e1ddea] bg-white text-[#211e29] hover:bg-gray-50",
        soft: "bg-[#eee7ff] text-[#221e2a] hover:bg-blue-100",
        danger: "bg-tomato border border-primary-dark text-primary-dark hover:bg-[#ff856c]",
        ghost: "text-gray-700 hover:bg-gray-100",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 px-3 text-xs",
        lg: "h-11 px-6 text-base",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-2xl border border-[#e1ddea] bg-white", className)}
      {...props}
    />
  );
}

export function Badge({
  children,
  tone = "blue",
  className,
}: {
  children: React.ReactNode;
  tone?: "blue" | "green" | "amber" | "red" | "gray";
  className?: string;
}) {
  const styles = {
    blue: "bg-[#eee7ff] text-[#221e2a] ring-blue-200",
    green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    amber: "bg-amber-50 text-amber-800 ring-amber-200",
    red: "bg-red-50 text-red-700 ring-red-200",
    gray: "bg-gray-100 text-gray-700 ring-gray-200",
  }[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-xl px-2 py-0.5 text-xs font-medium",
        styles,
        className
      )}
    >
      {children}
    </span>
  );
}

export const statusLabels:Record<string,string>={
  OPEN:"Open", ASSIGNED:"Assigned", ACKNOWLEDGED:"Accepted", IN_PROGRESS:"In progress",
  ON_HOLD:"On hold",RESOLUTION_PENDING:"Awaiting review",RESOLVED:"Resolved",
  CLOSED:"Closed",REOPENED:"Reopened",CANCELLED:"Cancelled",
};

export function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "CLOSED" || status === "RESOLVED"
      ? "green"
      : status === "OPEN" || status === "REOPENED"
        ? "amber"
        : status === "CANCELLED"
          ? "gray"
          : status === "ON_HOLD"
            ? "red"
            : "blue";
  return <Badge tone={tone}>{statusLabels[status]??status}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const tone =
    priority === "CRITICAL"
      ? "red"
      : priority === "HIGH"
        ? "amber"
        : priority === "MEDIUM"
          ? "blue"
          : "gray";
  return <Badge tone={tone}>{priority.slice(0,1)+priority.slice(1).toLowerCase()} priority</Badge>;
}

export const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "flex h-10 w-full rounded-xl border border-[#e1ddea] bg-white px-3 text-sm text-[#211e29] placeholder:text-gray-500 focus-visible:border-[#613ab7] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-200",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "flex min-h-[100px] w-full rounded-xl border border-[#e1ddea] bg-white px-3 py-2 text-sm text-[#211e29] placeholder:text-gray-500 focus-visible:border-[#613ab7] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-200",
        className
      )}
      {...props}
    />
  )
);
Textarea.displayName = "Textarea";

export const Select = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        "flex h-10 w-full rounded-xl border border-[#e1ddea] bg-white px-3 text-sm text-[#211e29] focus-visible:border-[#613ab7] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-blue-200",
        className
      )}
      {...props}
    />
  )
);
Select.displayName = "Select";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn("block text-sm font-medium text-[#211e29]", className)} {...props} />
  );
}
