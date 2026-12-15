output "dashboard_url" {
  value = datadog_dashboard_json.crud.url
}

output "monitor_ids" {
  value = {
    slow_route    = datadog_monitor.slow_route.id
    server_errors = datadog_monitor.server_errors.id
  }
}
