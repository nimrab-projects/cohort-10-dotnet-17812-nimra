using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using TaskFlow.API.Middleware;
using Xunit;

namespace TaskFlow.Tests;

public sealed class GlobalExceptionMiddlewareTests
{
    [Fact]
    public async Task InvokeAsync_ReturnsGenericErrorWithoutExceptionDetails()
    {
        var logger = new CapturingLogger<GlobalExceptionMiddleware>();
        var middleware = new GlobalExceptionMiddleware(
            _ => Task.FromException(new InvalidOperationException("password=do-not-disclose")),
            logger);
        var context = new DefaultHttpContext();
        await using var responseBody = new MemoryStream();
        context.Response.Body = responseBody;

        await middleware.InvokeAsync(context);

        Assert.Equal(StatusCodes.Status500InternalServerError, context.Response.StatusCode);
        responseBody.Position = 0;
        using var reader = new StreamReader(responseBody, Encoding.UTF8);
        var body = await reader.ReadToEndAsync();
        Assert.Contains("unexpected error occurred", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("do-not-disclose", body);
        Assert.DoesNotContain("do-not-disclose", string.Join(Environment.NewLine, logger.Messages));
        Assert.Contains("InvalidOperationException", string.Join(Environment.NewLine, logger.Messages));
    }

    private sealed class CapturingLogger<T> : ILogger<T>
    {
        public List<string> Messages { get; } = [];

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            Messages.Add(formatter(state, exception));
        }
    }
}
