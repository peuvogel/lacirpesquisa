import * as React from 'react';
import { ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

function Pagination({ className, ...props }: React.ComponentProps<'nav'>) {
  return (
    <nav
      role="navigation"
      aria-label="Paginação"
      data-slot="pagination"
      className={cn('mx-auto flex w-full justify-center', className)}
      {...props}
    />
  );
}

function PaginationContent({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn('flex flex-row items-center gap-0.5', className)}
      {...props}
    />
  );
}

function PaginationItem({ ...props }: React.ComponentProps<'li'>) {
  return <li data-slot="pagination-item" {...props} />;
}

type PaginationLinkProps = {
  isActive?: boolean;
} & React.ComponentProps<'button'>;

function PaginationLink({
  className,
  isActive,
  type = 'button',
  ...props
}: PaginationLinkProps) {
  return (
    <button
      type={type}
      aria-current={isActive ? 'page' : undefined}
      data-slot="pagination-link"
      data-active={isActive ? 'true' : undefined}
      className={cn(
        'inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-[7px] px-2 text-xs font-medium tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-35',
        isActive
          ? 'border border-white/[0.14] bg-white/[0.07] text-foreground hover:bg-white/[0.1]'
          : 'border border-transparent text-muted-foreground hover:bg-white/[0.05] hover:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

function PaginationPrevious({
  className,
  text = 'Anterior',
  ...props
}: PaginationLinkProps & { text?: string }) {
  return (
    <PaginationLink
      aria-label="Página anterior"
      className={cn('gap-1 px-2 text-muted-foreground hover:text-foreground', className)}
      {...props}
    >
      <ChevronLeft className="size-3.5" aria-hidden />
      <span className="hidden sm:inline">{text}</span>
    </PaginationLink>
  );
}

function PaginationNext({
  className,
  text = 'Próxima',
  ...props
}: PaginationLinkProps & { text?: string }) {
  return (
    <PaginationLink
      aria-label="Próxima página"
      className={cn('gap-1 px-2 text-muted-foreground hover:text-foreground', className)}
      {...props}
    >
      <span className="hidden sm:inline">{text}</span>
      <ChevronRight className="size-3.5" aria-hidden />
    </PaginationLink>
  );
}

function PaginationEllipsis({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      aria-hidden
      data-slot="pagination-ellipsis"
      className={cn('flex h-7 w-6 items-center justify-center text-muted-foreground/60', className)}
      {...props}
    >
      <MoreHorizontal className="size-3.5" />
      <span className="sr-only">Mais páginas</span>
    </span>
  );
}

/** Builds compact 0-indexed page items with ellipsis for tables with many pages. */
function buildPaginationItems(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, index) => index);
  }
  const items: Array<number | 'ellipsis'> = [0];
  const start = Math.max(1, currentPage - 1);
  const end = Math.min(totalPages - 2, currentPage + 1);
  if (start > 1) items.push('ellipsis');
  for (let page = start; page <= end; page += 1) {
    items.push(page);
  }
  if (end < totalPages - 2) items.push('ellipsis');
  items.push(totalPages - 1);
  return items;
}

export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  buildPaginationItems,
};

