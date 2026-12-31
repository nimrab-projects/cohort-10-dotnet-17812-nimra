using System.ComponentModel.DataAnnotations;

namespace TaskFlow.API.DTOs;

/// <summary>Payload for creating a task.</summary>
public sealed record CreateTaskRequest(
    [Required, MaxLength(200)] string Title,
    string Description,
    string Category,
    string Priority,
    string Status,
    DateTime DueDate,
    int? AssignedUserId
);

/// <summary>Payload for updating an existing task.</summary>
public sealed record UpdateTaskRequest(
    [Required, MaxLength(200)] string Title,
    string Description,
    string Category,
    string Priority,
    string Status,
    DateTime DueDate,
    int? AssignedUserId
);

/// <summary>Task returned to authenticated clients.</summary>
public sealed record TaskDto(
    int Id,
    string Title,
    string Description,
    string Category,
    string Priority,
    string Status,
    DateTime DueDate,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    int AssignedUserId,
    string AssignedUserName,
    bool IsDeleted,
    DateTime? DeletedAt
);

/// <summary>Dashboard status counts and optional team workload.</summary>
public sealed record DashboardSummaryDto(
    int CompletedCount,
    int InProgressCount,
    int PendingCount,
    int AtRiskCount,
    List<TeamWorkloadDto> TeamWorkload
);

/// <summary>Active and completed task totals for one team member.</summary>
public sealed record TeamWorkloadDto(int UserId, string FullName, int ActiveTasks, int CompletedTasks);

/// <summary>One task included in a JSON import.</summary>
public sealed record ImportTaskRequest(
    [Required, MaxLength(200)] string Title,
    string Description,
    string Category,
    string Priority,
    string Status,
    DateTime DueDate,
    int? AssignedUserId);

/// <summary>Result of importing tasks.</summary>
public sealed record ImportTasksResponse(int ImportedCount);
