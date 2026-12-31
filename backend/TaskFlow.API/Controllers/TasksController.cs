using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TaskFlow.API.DTOs;
using TaskFlow.API.Services;

namespace TaskFlow.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class TasksController : ControllerBase
{
    private readonly ITaskService _taskService;

    public TasksController(ITaskService taskService) => _taskService = taskService;

    private int CurrentUserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private string CurrentUserName => User.FindFirstValue(ClaimTypes.Name) ?? "User";
    private bool IsAdmin => User.IsInRole("Admin");

    [HttpGet("dashboard")]
    public async Task<ActionResult<DashboardSummaryDto>> GetDashboard(CancellationToken cancellationToken) =>
        Ok(await _taskService.GetDashboardAsync(CurrentUserId, IsAdmin, cancellationToken));

    [HttpGet]
    public async Task<ActionResult<List<TaskDto>>> GetTasks(
        [FromQuery] string? status,
        [FromQuery] string? priority,
        [FromQuery] string? search,
        [FromQuery] bool includeDeleted = false,
        CancellationToken cancellationToken = default) =>
        Ok(await _taskService.GetTasksAsync(CurrentUserId, IsAdmin, status, priority, search, includeDeleted, cancellationToken));

    [HttpGet("{id:int}")]
    public async Task<ActionResult<TaskDto>> GetTask(int id, CancellationToken cancellationToken)
    {
        var task = await _taskService.GetTaskByIdAsync(id, CurrentUserId, IsAdmin, cancellationToken: cancellationToken);
        return task == null ? NotFound() : Ok(task);
    }

    [HttpPost]
    public async Task<ActionResult<TaskDto>> CreateTask(CreateTaskRequest req, CancellationToken cancellationToken)
    {
        var created = await _taskService.CreateTaskAsync(req, CurrentUserId, CurrentUserName, IsAdmin, cancellationToken);
        return CreatedAtAction(nameof(GetTask), new { id = created.Id }, created);
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<TaskDto>> UpdateTask(int id, UpdateTaskRequest req, CancellationToken cancellationToken)
    {
        var updated = await _taskService.UpdateTaskAsync(id, req, CurrentUserId, CurrentUserName, IsAdmin, cancellationToken);
        return updated == null ? NotFound() : Ok(updated);
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> DeleteTask(int id, CancellationToken cancellationToken)
    {
        var ok = await _taskService.DeleteTaskAsync(id, CurrentUserId, CurrentUserName, IsAdmin, cancellationToken);
        return ok ? NoContent() : NotFound();
    }

    [HttpPost("{id:int}/restore")]
    public async Task<ActionResult<TaskDto>> RestoreTask(int id, CancellationToken cancellationToken)
    {
        var restored = await _taskService.RestoreTaskAsync(
            id, CurrentUserId, CurrentUserName, IsAdmin, cancellationToken);
        return restored == null ? NotFound() : Ok(restored);
    }

    [HttpPost("import")]
    public async Task<ActionResult<ImportTasksResponse>> ImportTasks(
        [FromBody] List<ImportTaskRequest> requests,
        CancellationToken cancellationToken)
    {
        if (requests.Count == 0)
            return BadRequest(new { message = "No tasks were provided." });
        if (requests.Count > 500)
            return BadRequest(new { message = "A maximum of 500 tasks can be imported at once." });

        var imported = 0;
        foreach (var request in requests)
        {
            var assigneeId = IsAdmin && request.AssignedUserId.HasValue
                ? request.AssignedUserId.Value
                : CurrentUserId;
            var created = await _taskService.CreateTaskAsync(
                new CreateTaskRequest(
                    request.Title, request.Description, request.Category, request.Priority,
                    request.Status, request.DueDate, assigneeId),
                CurrentUserId, CurrentUserName, IsAdmin, cancellationToken);
            imported++;
        }

        return Ok(new ImportTasksResponse(imported));
    }
}
