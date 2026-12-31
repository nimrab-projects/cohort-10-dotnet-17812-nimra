using Microsoft.EntityFrameworkCore;
using TaskFlow.API.Data;
using TaskFlow.API.DTOs;
using TaskFlow.API.Models;
using TaskFlow.API.Services;
using Xunit;

namespace TaskFlow.Tests;

public class TaskServiceTests
{
    private static AppDbContext CreateDb(string name)
    {
        var opts = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(name)
            .Options;
        return new AppDbContext(opts);
    }

    [Fact]
    public async Task CreateTask_RegularUser_AssignsToSelfAndLogsAudit()
    {
        using var db = CreateDb(nameof(CreateTask_RegularUser_AssignsToSelfAndLogsAudit));
        db.Users.Add(new User { Id = 1, FullName = "Sara Khan", Email = "sara@taskflow.dev", Role = "User" });
        await db.SaveChangesAsync();

        var service = new TaskService(db, new AuditService(db));
        var created = await service.CreateTaskAsync(
            new CreateTaskRequest("Write tests", "xUnit coverage", "Testing", "High", "Pending", DateTime.UtcNow.AddDays(2), 999),
            currentUserId: 1, currentUserName: "Sara Khan", isAdmin: false
        );

        Assert.Equal(1, created.AssignedUserId);
        Assert.Equal(1, await db.AuditLogs.CountAsync());
    }

    [Fact]
    public async Task GetTasks_RegularUser_OnlySeesOwnTasks()
    {
        using var db = CreateDb(nameof(GetTasks_RegularUser_OnlySeesOwnTasks));
        db.Users.AddRange(
            new User { Id = 1, FullName = "Hira Babar", Email = "hira@taskflow.dev", Role = "Admin" },
            new User { Id = 2, FullName = "Sara Khan", Email = "sara@taskflow.dev", Role = "User" }
        );
        db.Tasks.AddRange(
            new TaskItem { Title = "Admin Task", AssignedUserId = 1, Status = "Pending" },
            new TaskItem { Title = "User Task", AssignedUserId = 2, Status = "InProgress" }
        );
        await db.SaveChangesAsync();

        var service = new TaskService(db, new AuditService(db));
        var userTasks = await service.GetTasksAsync(2, isAdmin: false, null, null, null);
        var adminTasks = await service.GetTasksAsync(1, isAdmin: true, null, null, null);

        Assert.Single(userTasks);
        Assert.Equal("User Task", userTasks[0].Title);
        Assert.Equal(2, adminTasks.Count);
    }

    [Fact]
    public async Task SeedAsync_ExistingDemoUsers_AddsChartTasksOnlyOnce()
    {
        using var db = CreateDb(nameof(SeedAsync_ExistingDemoUsers_AddsChartTasksOnlyOnce));
        db.Users.AddRange(
            new User { Id = 1, FullName = "Hira Babar", Email = "hira@taskflow.dev", Role = "Admin" },
            new User { Id = 2, FullName = "Sara Khan", Email = "sara@taskflow.dev", Role = "User" }
        );
        await db.SaveChangesAsync();

        await DbSeeder.SeedAsync(db);
        var firstCount = await db.Tasks.CountAsync();
        await DbSeeder.SeedAsync(db);

        var saraTasks = await db.Tasks.Where(task => task.AssignedUserId == 2).ToListAsync();
        Assert.Equal(12, firstCount);
        Assert.Equal(firstCount, await db.Tasks.CountAsync());
        Assert.Equal(6, saraTasks.Count);
        Assert.Equal(6, saraTasks.Select(task => task.CreatedAt.Date).Distinct().Count());
        Assert.Contains(saraTasks, task => task.Status == "InProgress");
        Assert.Contains(saraTasks, task => task.Status == "Pending");
        Assert.Contains(saraTasks, task => task.Status == "Completed");
    }
}
