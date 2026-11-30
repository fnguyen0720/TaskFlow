const ranks = { High: 0, Medium: 1, Low: 2 };

export function clockMinutes(time) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function clockLabel(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map(value => String(value).padStart(2, "0")).join(":");
}

export function createDayPlan(tasks, estimates, blockedIds, date, start, end) {
  const deadline = task => task.dueDate?.slice(0, 10) || "9999-12-31";
  const ordered = tasks.filter(task => !task.completed && estimates[task.id])
    .sort((a, b) => Number(deadline(a) > date) - Number(deadline(b) > date) ||
      (ranks[a.priority] ?? 3) - (ranks[b.priority] ?? 3) ||
      deadline(a).localeCompare(deadline(b)) || a.id - b.id);
  const blocks = [];
  const remaining = [];
  let cursor = start;
  for (const task of ordered) {
    const duration = Number(estimates[task.id]);
    const blocked = blockedIds.includes(task.id);
    if (blocked || !Number.isInteger(duration) || duration < 5 || cursor + duration > end) {
      remaining.push({ taskId: task.id, duration, blocked });
      continue;
    }
    blocks.push({ taskId: task.id, start: cursor, duration });
    cursor += duration;
  }
  return { start, end, blocks, remaining };
}

export function moveBlock(plan, taskId, start) {
  const block = plan.blocks.find(item => item.taskId === taskId);
  if (!block || !Number.isInteger(start) || start < plan.start || start + block.duration > plan.end ||
      plan.blocks.some(item => item.taskId !== taskId &&
        start < item.start + item.duration && start + block.duration > item.start)) return null;
  return { ...plan, blocks: plan.blocks.map(item => item.taskId === taskId ? { ...item, start } : item)
    .sort((a, b) => a.start - b.start) };
}
