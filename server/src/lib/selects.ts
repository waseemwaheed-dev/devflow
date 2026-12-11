export const userSummary = { id: true, name: true, email: true, avatarUrl: true } as const;

export const taskInclude = {
  assignee: { select: userSummary },
  reporter: { select: userSummary },
  _count: { select: { comments: true, attachments: true } },
} as const;
