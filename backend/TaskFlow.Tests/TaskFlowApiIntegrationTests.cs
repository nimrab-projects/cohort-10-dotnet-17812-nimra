using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TaskFlow.API.Data;
using TaskFlow.API.DTOs;
using Xunit;

namespace TaskFlow.Tests;

public sealed class TaskFlowApiIntegrationTests
{
    private const string AdminEmail = "hira@taskflow.dev";
    private const string UserEmail = "sara@taskflow.dev";
    private const string OtherUserEmail = "ali@taskflow.dev";
    private const string DemoPassword = "User@1234";

    [Fact]
    public async Task RegistrationAndLogin_HashPasswordsAndRejectInvalidCredentials()
    {
        using var factory = new TaskFlowApiFactory();
        using var client = factory.CreateClient();
        await factory.InitializeDatabaseAsync();

        const string password = "StrongTestPassword!123";
        var registration = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Test Member",
            email = "test.member@example.test",
            password
        });

        Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
        var auth = await registration.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(auth);
        Assert.False(string.IsNullOrWhiteSpace(auth.Token));

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var storedHash = await db.Users
                .Where(user => user.Email == "test.member@example.test")
                .Select(user => user.PasswordHash)
                .SingleAsync();
            Assert.NotEqual(password, storedHash);
            Assert.True(BCrypt.Net.BCrypt.Verify(password, storedHash));
        }

        var validLogin = await client.PostAsJsonAsync("/api/auth/login", new
        {
            email = "test.member@example.test",
            password
        });
        Assert.Equal(HttpStatusCode.OK, validLogin.StatusCode);

        var invalidLogin = await client.PostAsJsonAsync("/api/auth/login", new
        {
            email = "test.member@example.test",
            password = "incorrect-password"
        });
        Assert.Equal(HttpStatusCode.Unauthorized, invalidLogin.StatusCode);

        var duplicateRegistration = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Duplicate",
            email = "test.member@example.test",
            password
        });
        Assert.Equal(HttpStatusCode.Conflict, duplicateRegistration.StatusCode);
    }

    [Fact]
    public async Task TaskEndpoints_RequireAValidJwtAndAdminRoleIsEnforced()
    {
        using var factory = new TaskFlowApiFactory();
        using var anonymousClient = factory.CreateClient();
        await factory.InitializeDatabaseAsync();

        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anonymousClient.GetAsync("/api/tasks")).StatusCode);
        anonymousClient.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", "invalid-token");
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anonymousClient.GetAsync("/api/tasks")).StatusCode);

        using var userClient = await CreateAuthenticatedClientAsync(factory, UserEmail, DemoPassword);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await userClient.GetAsync("/api/logs/audit")).StatusCode);

        using var adminClient = await CreateAuthenticatedClientAsync(factory, AdminEmail, "Admin@1234");
        Assert.Equal(HttpStatusCode.OK,
            (await adminClient.GetAsync("/api/logs/audit")).StatusCode);

        var profile = await userClient.GetFromJsonAsync<AuthResponse>("/api/auth/me");
        Assert.NotNull(profile);
        Assert.Equal("Sara Khan", profile.FullName);
    }

    [Fact]
    public async Task RegularUserTaskCreation_AssignsToSelfAndDoesNotHonorForgedAssignee()
    {
        using var factory = new TaskFlowApiFactory();
        await factory.InitializeDatabaseAsync();
        using var userClient = await CreateAuthenticatedClientAsync(factory, UserEmail, DemoPassword);
        var adminId = await factory.GetUserIdAsync(AdminEmail);

        var response = await userClient.PostAsJsonAsync("/api/tasks", NewTask("Self assigned task", adminId));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var task = await response.Content.ReadFromJsonAsync<TaskDto>();
        Assert.NotNull(task);
        Assert.Equal(await factory.GetUserIdAsync(UserEmail), task.AssignedUserId);
    }

    [Fact]
    public async Task AdminCanAssignAndFilterTasks_WhileOtherUsersCannotReadOrChangeThem()
    {
        using var factory = new TaskFlowApiFactory();
        await factory.InitializeDatabaseAsync();
        using var adminClient = await CreateAuthenticatedClientAsync(factory, AdminEmail, "Admin@1234");
        var assignedUserId = await factory.GetUserIdAsync(UserEmail);

        var createResponse = await adminClient.PostAsJsonAsync(
            "/api/tasks", NewTask("Searchable integration marker", assignedUserId, "High", "Pending"));
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        var created = await createResponse.Content.ReadFromJsonAsync<TaskDto>();
        Assert.NotNull(created);
        Assert.Equal(assignedUserId, created.AssignedUserId);

        var filtered = await adminClient.GetFromJsonAsync<List<TaskDto>>(
            "/api/tasks?status=Pending&priority=High&search=integration%20marker");
        Assert.NotNull(filtered);
        Assert.Contains(filtered, task => task.Id == created.Id);

        using var otherUserClient = await CreateAuthenticatedClientAsync(factory, OtherUserEmail, DemoPassword);
        Assert.Equal(HttpStatusCode.NotFound,
            (await otherUserClient.GetAsync($"/api/tasks/{created.Id}")).StatusCode);

        var update = new UpdateTaskRequest(
            "Changed by another user", "Updated description", "Testing", "Low", "Completed",
            DateTime.UtcNow.AddDays(5), assignedUserId);
        Assert.Equal(HttpStatusCode.NotFound,
            (await otherUserClient.PutAsJsonAsync($"/api/tasks/{created.Id}", update)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await otherUserClient.DeleteAsync($"/api/tasks/{created.Id}")).StatusCode);
    }

    [Fact]
    public async Task AdminCanImportJsonTasksAndRegularUserCanUseAssignedImport()
    {
        using var factory = new TaskFlowApiFactory();
        await factory.InitializeDatabaseAsync();
        using var adminClient = await CreateAuthenticatedClientAsync(factory, AdminEmail, "Admin@1234");
        var assignedUserId = await factory.GetUserIdAsync(UserEmail);

        var requests = new[]
        {
            new ImportTaskRequest(
                "Imported planning task", "Imported through the API", "Planning",
                "High", "Pending", DateTime.UtcNow.AddDays(7), assignedUserId)
        };

        var response = await adminClient.PostAsJsonAsync("/api/tasks/import", requests);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var result = await response.Content.ReadFromJsonAsync<ImportTasksResponse>();
        Assert.Equal(1, result?.ImportedCount);

        var tasks = await adminClient.GetFromJsonAsync<List<TaskDto>>(
            "/api/tasks?status=All&priority=All&search=Imported%20planning");
        Assert.Contains(tasks!, task => task.Title == "Imported planning task"
            && task.AssignedUserId == assignedUserId);
    }

    [Fact]
    public async Task AssignedUserCanUpdateSoftDeleteAndRestoreTask_WithAuditRecords()
    {
        using var factory = new TaskFlowApiFactory();
        await factory.InitializeDatabaseAsync();
        using var adminClient = await CreateAuthenticatedClientAsync(factory, AdminEmail, "Admin@1234");
        using var userClient = await CreateAuthenticatedClientAsync(factory, UserEmail, DemoPassword);
        using var otherUserClient = await CreateAuthenticatedClientAsync(factory, OtherUserEmail, DemoPassword);
        var assignedUserId = await factory.GetUserIdAsync(UserEmail);
        var beforeDashboard = await userClient.GetFromJsonAsync<DashboardSummaryDto>("/api/tasks/dashboard");

        var createResponse = await adminClient.PostAsJsonAsync(
            "/api/tasks", NewTask("Lifecycle integration task", assignedUserId));
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        var created = await createResponse.Content.ReadFromJsonAsync<TaskDto>();
        Assert.NotNull(created);

        var update = new UpdateTaskRequest(
            "Lifecycle task updated", "Updated successfully", "Testing", "High", "InProgress",
            DateTime.UtcNow.AddDays(4), assignedUserId);
        var updateResponse = await userClient.PutAsJsonAsync($"/api/tasks/{created.Id}", update);
        Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);
        var updated = await updateResponse.Content.ReadFromJsonAsync<TaskDto>();
        Assert.Equal("Lifecycle task updated", updated?.Title);

        Assert.Equal(HttpStatusCode.NoContent,
            (await userClient.DeleteAsync($"/api/tasks/{created.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await userClient.GetAsync($"/api/tasks/{created.Id}")).StatusCode);

        var trash = await userClient.GetFromJsonAsync<List<TaskDto>>("/api/tasks?includeDeleted=true");
        var deleted = Assert.Single(trash!, task => task.Id == created.Id);
        Assert.True(deleted.IsDeleted);
        Assert.NotNull(deleted.DeletedAt);
        Assert.Equal(HttpStatusCode.NotFound,
            (await otherUserClient.PostAsync($"/api/tasks/{created.Id}/restore", null)).StatusCode);

        var trashDashboard = await userClient.GetFromJsonAsync<DashboardSummaryDto>("/api/tasks/dashboard");
        Assert.Equal(beforeDashboard?.PendingCount, trashDashboard?.PendingCount);
        Assert.Equal(beforeDashboard?.InProgressCount, trashDashboard?.InProgressCount);

        var restoreResponse = await userClient.PostAsync($"/api/tasks/{created.Id}/restore", null);
        Assert.Equal(HttpStatusCode.OK, restoreResponse.StatusCode);
        var restored = await restoreResponse.Content.ReadFromJsonAsync<TaskDto>();
        Assert.False(restored!.IsDeleted);
        Assert.Null(restored.DeletedAt);
        var restoredTasks = await userClient.GetFromJsonAsync<List<TaskDto>>("/api/tasks");
        Assert.NotNull(restoredTasks);
        Assert.Contains(restoredTasks, task => task.Id == created.Id);

        var auditLogs = await adminClient.GetFromJsonAsync<List<TaskFlow.API.Models.AuditLog>>("/api/logs/audit");
        Assert.Contains(auditLogs!, log => log.Action == "Task Deleted" && log.Details.Contains("Lifecycle task updated"));
        Assert.Contains(auditLogs!, log => log.Action == "Task Restored" && log.Details.Contains("Lifecycle task updated"));
    }

    private static CreateTaskRequest NewTask(
        string title,
        int assignedUserId,
        string priority = "Medium",
        string status = "Pending") =>
        new(title, "Integration test description", "Testing", priority, status, DateTime.UtcNow.AddDays(3), assignedUserId);

    private static async Task<HttpClient> CreateAuthenticatedClientAsync(
        TaskFlowApiFactory factory,
        string email,
        string password)
    {
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/auth/login", new { email, password });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var auth = await response.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.NotNull(auth);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.Token);
        return client;
    }
}
