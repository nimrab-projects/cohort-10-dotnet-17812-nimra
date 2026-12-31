using Microsoft.EntityFrameworkCore;
using TaskFlow.API.Data;
using TaskFlow.API.DTOs;
using TaskFlow.API.Models;

namespace TaskFlow.API.Services;

public interface ITaskService
{
    Task<DashboardSummaryDto> GetDashboardAsync(int userId, bool isAdmin, CancellationToken cancellationToken = default);
    Task<List<TaskDto>> GetTasksAsync(int userId, bool isAdmin, string? status, string? priority, string? search, bool includeDeleted = false, CancellationToken cancellationToken = default);
    Task<TaskDto?> GetTaskByIdAsync(int id, int userId, bool isAdmin, bool includeDeleted = false, CancellationToken cancellationToken = default);
    Task<TaskDto> CreateTaskAsync(CreateTaskRequest req, int currentUserId, string currentUserName, bool isAdmin, CancellationToken cancellationToken = default);
    Task<TaskDto?> UpdateTaskAsync(int id, UpdateTaskRequest req, int currentUserId, string currentUserName, bool isAdmin, CancellationToken cancellationToken = default);
    Task<bool> DeleteTaskAsync(int id, int currentUserId, string currentUserName, bool isAdmin, CancellationToken cancellationToken = default);
    Task<TaskDto?> RestoreTaskAsync(int id, int currentUserId, string currentUserName, bool isAdmin, CancellationToken cancellationToken);
}

public class TaskService : ITaskService
{
    private readonly AppDbContext _db;
    private readonly IAuditService _audit;
    private readonly ITaskRealtimeNotifier? _realtime;

    public TaskService(AppDbContext db, IAuditService audit, ITaskRealtimeNotifier? realtime = null)
    {
        _db = db;
        _audit = audit;
        _realtime = realtime;
    }

    public async Task<DashboardSummaryDto> GetDashboardAsync(int userId, bool isAdmin, CancellationToken cancellationToken = default)
    {
        var query = _db.Tasks.AsQueryable();
        if (!isAdmin) query = query.Where(t => t.AssignedUserId == userId);

        var tasks = await query.ToListAsync(cancellationToken);
        var completed = tasks.Count(t => t.Status == "Completed");
        var inProgress = tasks.Count(t => t.Status == "InProgress");
        var pending = tasks.Count(t => t.Status == "Pending");
        var atRisk = tasks.Count(t => t.Status != "Completed" && t.DueDate.Date <= DateTime.UtcNow.Date.AddDays(1));

        var workload = new List<TeamWorkloadDto>();
        if (isAdmin)
        {
            workload = await _db.Users
                .Include(u => u.AssignedTasks)
                .Select(u => new TeamWorkloadDto(
                    u.Id,
                    u.FullName,
                    u.AssignedTasks.Count(t => t.Status != "Completed"),
                    u.AssignedTasks.Count(t => t.Status == "Completed")
                ))
                .ToListAsync(cancellationToken);
        }

        return new DashboardSummaryDto(completed, inProgress, pending, atRisk, workload);
    }

    public async Task<List<TaskDto>> GetTasksAsync(
        int userId,
        bool isAdmin,
        string? status,
        string? priority,
        string? search,
        bool includeDeleted = false,
        CancellationToken cancellationToken = default)
    {
        var source = includeDeleted ? _db.Tasks.IgnoreQueryFilters() : _db.Tasks.AsQueryable();
        IQueryable<TaskItem> query = source.Include(t => t.AssignedUser);
        if (!isAdmin) query = query.Where(t => t.AssignedUserId == userId);
        if (!string.IsNullOrWhiteSpace(status) && status != "All") query = query.Where(t => t.Status == status);
        if (!string.IsNullOrWhiteSpace(priority) && priority != "All") query = query.Where(t => t.Priority == priority);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(t => t.Title.ToLower().Contains(term) || t.Category.ToLower().Contains(term));
        }

        return await query.OrderBy(t => t.DueDate).Select(t => ToDto(t)).ToListAsync(cancellationToken);
    }

    public async Task<TaskDto?> GetTaskByIdAsync(int id, int userId, bool isAdmin, bool includeDeleted = false, CancellationToken cancellationToken = default)
    {
        var source = includeDeleted ? _db.Tasks.IgnoreQueryFilters() : _db.Tasks.AsQueryable();
        var task = await source.Include(t => t.AssignedUser).FirstOrDefaultAsync(t => t.Id == id, cancellationToken);
        if (task == null || (!isAdmin && task.AssignedUserId != userId)) return null;
        return ToDto(task);
    }

    public async Task<TaskDto> CreateTaskAsync(CreateTaskRequest req, int currentUserId, string currentUserName, bool isAdmin, CancellationToken cancellationToken = default)
    {
        var assigneeId = (isAdmin && req.AssignedUserId.HasValue) ? req.AssignedUserId.Value : currentUserId;
        var task = new TaskItem
        {
            Title = req.Title,
            Description = req.Description,
            Category = string.IsNullOrWhiteSpace(req.Category) ? "General" : req.Category,
            Priority = req.Priority,
            Status = req.Status,
            DueDate = req.DueDate,
            AssignedUserId = assigneeId,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };
        _db.Tasks.Add(task);
        await _db.SaveChangesAsync(cancellationToken);
        await _db.Entry(task).Reference(t => t.AssignedUser).LoadAsync(cancellationToken);

        await _audit.LogAsync(currentUserId, currentUserName, "Task Created", "Task", $"Created '{task.Title}'.", cancellationToken);
        if (_realtime is not null) await _realtime.TaskChangedAsync(cancellationToken);
        return ToDto(task);
    }

    public async Task<TaskDto?> UpdateTaskAsync(int id, UpdateTaskRequest req, int currentUserId, string currentUserName, bool isAdmin, CancellationToken cancellationToken = default)
    {
        var task = await _db.Tasks.Include(t => t.AssignedUser).FirstOrDefaultAsync(t => t.Id == id, cancellationToken);
        if (task == null || (!isAdmin && task.AssignedUserId != currentUserId)) return null;

        task.Title = req.Title;
        task.Description = req.Description;
        task.Category = req.Category;
        task.Priority = req.Priority;
        task.Status = req.Status;
        task.DueDate = req.DueDate;
        task.UpdatedAt = DateTime.UtcNow;
        if (isAdmin && req.AssignedUserId.HasValue) task.AssignedUserId = req.AssignedUserId.Value;

        await _db.SaveChangesAsync(cancellationToken);
        await _db.Entry(task).Reference(t => t.AssignedUser).LoadAsync(cancellationToken);

        await _audit.LogAsync(currentUserId, currentUserName, "Task Updated", "Task", $"Updated '{task.Title}' (Status: {task.Status}).", cancellationToken);
        if (_realtime is not null) await _realtime.TaskChangedAsync(cancellationToken);
        return ToDto(task);
    }

    public async Task<bool> DeleteTaskAsync(int id, int currentUserId, string currentUserName, bool isAdmin, CancellationToken cancellationToken = default)
    {
        var task = await _db.Tasks.FirstOrDefaultAsync(t => t.Id == id, cancellationToken);
        if (task == null || (!isAdmin && task.AssignedUserId != currentUserId)) return false;

        var deletedAt = DateTime.UtcNow;
        task.IsDeleted = true;
        task.DeletedAt = deletedAt;
        task.UpdatedAt = deletedAt;
        await _db.SaveChangesAsync(cancellationToken);

        await _audit.LogAsync(currentUserId, currentUserName, "Task Deleted", "Task", $"Soft-deleted '{task.Title}'.", cancellationToken);
        if (_realtime is not null) await _realtime.TaskChangedAsync(cancellationToken);
        return true;
    }

    public async Task<TaskDto?> RestoreTaskAsync(
        int id,
        int currentUserId,
        string currentUserName,
        bool isAdmin,
        CancellationToken cancellationToken)
    {
        var task = await _db.Tasks
            .IgnoreQueryFilters()
            .Include(t => t.AssignedUser)
            .FirstOrDefaultAsync(t => t.Id == id, cancellationToken);
        if (task == null || !task.IsDeleted || (!isAdmin && task.AssignedUserId != currentUserId)) return null;

        task.IsDeleted = false;
        task.DeletedAt = null;
        task.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(cancellationToken);

        await _audit.LogAsync(currentUserId, currentUserName, "Task Restored", "Task", $"Restored '{task.Title}'.", cancellationToken);
        if (_realtime is not null) await _realtime.TaskChangedAsync(cancellationToken);
        return ToDto(task);
    }

    private static TaskDto ToDto(TaskItem t) => new(
        t.Id, t.Title, t.Description, t.Category, t.Priority, t.Status,
        t.DueDate, t.CreatedAt, t.UpdatedAt, t.AssignedUserId, t.AssignedUser?.FullName ?? "Unknown",
        t.IsDeleted, t.DeletedAt
    );
}
