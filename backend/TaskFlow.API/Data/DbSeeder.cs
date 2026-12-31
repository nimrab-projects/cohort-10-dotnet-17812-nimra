using Microsoft.EntityFrameworkCore;
using TaskFlow.API.Models;

namespace TaskFlow.API.Data;

public static class DbSeeder
{
    public static async Task SeedAsync(AppDbContext db)
    {
        if (!await db.Users.AnyAsync())
        {
            var admin = new User
            {
                FullName = "Hira Babar",
                Email = "hira@taskflow.dev",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("Admin@1234"),
                Role = "Admin"
            };
            var sara = new User
            {
                FullName = "Sara Khan",
                Email = "sara@taskflow.dev",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("User@1234"),
                Role = "User"
            };
            var ali = new User
            {
                FullName = "Ali Raza",
                Email = "ali@taskflow.dev",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("User@1234"),
                Role = "User"
            };
            var rabia = new User
            {
                FullName = "Rabia Arif",
                Email = "rabia@taskflow.dev",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("User@1234"),
                Role = "User"
            };

            db.Users.AddRange(admin, sara, ali, rabia);
            await db.SaveChangesAsync();

            db.Tasks.AddRange(
                new TaskItem { Title = "Configure JWT Role Authorization", Description = "Lock admin endpoints using [Authorize(Roles = 'Admin')].", Category = "Security", Priority = "Urgent", Status = "Completed", DueDate = DateTime.UtcNow.AddDays(-1), AssignedUserId = admin.Id },
                new TaskItem { Title = "Setup Serilog Rolling File Sink", Description = "Write technical logs daily to Logs/log-.txt with FileShare.ReadWrite.", Category = "Backend", Priority = "High", Status = "InProgress", DueDate = DateTime.UtcNow, AssignedUserId = sara.Id },
                new TaskItem { Title = "Build Task CRUD React Screens", Description = "Implement list filters, detail view, and reusable form.", Category = "Frontend", Priority = "High", Status = "InProgress", DueDate = DateTime.UtcNow.AddDays(2), AssignedUserId = ali.Id },
                new TaskItem { Title = "Write xUnit Controller Tests", Description = "Achieve coverage for auth and task services.", Category = "Testing", Priority = "Medium", Status = "Pending", DueDate = DateTime.UtcNow.AddDays(-2), AssignedUserId = rabia.Id },
                new TaskItem { Title = "Integrate SonarQube Rules", Description = "Add sonar-project.properties and fix code smells.", Category = "DevOps", Priority = "Low", Status = "Pending", DueDate = DateTime.UtcNow.AddDays(5), AssignedUserId = sara.Id }
            );

            db.AuditLogs.AddRange(
                new AuditLog { UserId = admin.Id, UserName = "Hira Babar", Action = "System Initialized", EntityName = "System", Details = "Seeded default users and tasks." },
                new AuditLog { UserId = sara.Id, UserName = "Sara Khan", Action = "Task Updated", EntityName = "Task", Details = "Moved 'Setup Serilog Rolling File Sink' to InProgress." }
            );

            await db.SaveChangesAsync();
        }

        var demoTaskSeeds = new (string Email, string Title, string Category, string Priority, string Status, int CreatedDaysAgo, int DueDaysFromToday)[]
        {
            ("hira@taskflow.dev", "Refine sprint roadmap", "Planning", "High", "Completed", 6, -1),
            ("hira@taskflow.dev", "Review team capacity", "Planning", "High", "InProgress", 5, 1),
            ("hira@taskflow.dev", "Draft release notes", "Documentation", "Medium", "Pending", 4, 2),
            ("hira@taskflow.dev", "Approve access checklist", "Security", "Urgent", "Completed", 3, 3),
            ("hira@taskflow.dev", "Update project milestones", "Planning", "Medium", "InProgress", 2, 1),
            ("hira@taskflow.dev", "Prepare weekly handoff", "Documentation", "Low", "Pending", 1, 4),
            ("sara@taskflow.dev", "Polish dashboard summary", "Frontend", "High", "Completed", 6, -1),
            ("sara@taskflow.dev", "Build notification panel", "Frontend", "High", "InProgress", 5, 1),
            ("sara@taskflow.dev", "Verify task filters", "Testing", "Medium", "Pending", 4, 2),
            ("sara@taskflow.dev", "Document onboarding steps", "Documentation", "Low", "Completed", 3, 3),
            ("sara@taskflow.dev", "Review responsive layout", "Frontend", "Medium", "InProgress", 2, 1),
            ("sara@taskflow.dev", "Prepare design handoff", "Frontend", "Low", "Pending", 1, 4),
            ("ali@taskflow.dev", "Complete payment flow review", "Backend", "High", "Completed", 6, -1),
            ("ali@taskflow.dev", "Fix task detail actions", "Frontend", "Urgent", "InProgress", 5, 1),
            ("ali@taskflow.dev", "Add API validation cases", "Testing", "Medium", "Pending", 4, 2),
            ("ali@taskflow.dev", "Check assignment permissions", "Security", "High", "Completed", 3, 3),
            ("ali@taskflow.dev", "Improve query performance", "Backend", "Medium", "InProgress", 2, 1),
            ("ali@taskflow.dev", "Draft deployment notes", "Documentation", "Low", "Pending", 1, 4),
            ("rabia@taskflow.dev", "Finish regression checklist", "Testing", "High", "Completed", 6, -1),
            ("rabia@taskflow.dev", "Test account switching", "Testing", "Medium", "InProgress", 5, 1),
            ("rabia@taskflow.dev", "Review due date behavior", "Testing", "Medium", "Pending", 4, 2),
            ("rabia@taskflow.dev", "Add dashboard test cases", "Testing", "High", "Completed", 3, 3),
            ("rabia@taskflow.dev", "Check accessibility labels", "Accessibility", "Medium", "InProgress", 2, 1),
            ("rabia@taskflow.dev", "Summarize QA findings", "Documentation", "Low", "Pending", 1, 4)
        };

        var demoEmails = demoTaskSeeds.Select(seed => seed.Email).Distinct().ToArray();
        var demoUsers = await db.Users
            .Where(user => demoEmails.Contains(user.Email))
            .ToDictionaryAsync(user => user.Email);
        var demoUserIds = demoUsers.Values.Select(user => user.Id).ToArray();
        var demoTitles = demoTaskSeeds.Select(seed => seed.Title).ToArray();
        var existingDemoTasks = await db.Tasks
            .Where(task => demoUserIds.Contains(task.AssignedUserId) && demoTitles.Contains(task.Title))
            .Select(task => new { task.AssignedUserId, task.Title })
            .ToListAsync();
        var existingDemoKeys = existingDemoTasks
            .Select(task => $"{task.AssignedUserId}:{task.Title}")
            .ToHashSet();

        foreach (var seed in demoTaskSeeds)
        {
            if (!demoUsers.TryGetValue(seed.Email, out var assignee)) continue;
            if (!existingDemoKeys.Add($"{assignee.Id}:{seed.Title}")) continue;

            var createdAt = DateTime.UtcNow.Date.AddDays(-seed.CreatedDaysAgo).AddHours(9);
            db.Tasks.Add(new TaskItem
            {
                Title = seed.Title,
                Description = $"Sample dashboard task for {assignee.FullName}.",
                Category = seed.Category,
                Priority = seed.Priority,
                Status = seed.Status,
                CreatedAt = createdAt,
                UpdatedAt = createdAt,
                DueDate = DateTime.UtcNow.Date.AddDays(seed.DueDaysFromToday),
                AssignedUserId = assignee.Id
            });
        }

        await db.SaveChangesAsync();
    }
}
