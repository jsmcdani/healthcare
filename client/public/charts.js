// client/public/charts.js
class DashboardCharts {
  constructor() {
    this.charts = {};
    this.colors = {
      primary: '#3498db',
      success: '#2ecc71',
      warning: '#f39c12',
      danger: '#e74c3c',
      info: '#17a2b8',
      light: '#f8f9fa',
      dark: '#343a40'
    };
    
    this.gradients = {};
    this.currentChart = 'requests';
    this.timeRange = '24h';
    
    this.init();
  }
  
  init() {
    // Set Chart.js defaults
    Chart.defaults.font.family = "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif";
    Chart.defaults.font.size = 12;
    Chart.defaults.color = '#6c757d';
    
    this.initializeCharts();
    this.setupChartControls();
  }
  
  initializeCharts() {
    this.initMainChart();
    this.initDistributionChart();
  }
  
  initMainChart() {
    const ctx = document.getElementById('main-chart');
    if (!ctx) return;
    
    // Create gradients
    this.createGradients(ctx);
    
    this.charts.main = new Chart(ctx, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            label: 'Requests',
            data: [],
            borderColor: this.colors.primary,
            backgroundColor: this.gradients.primary,
            borderWidth: 2,
            fill: true,
            tension: 0.4,
            pointRadius: 3,
            pointHoverRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: false
          },
          tooltip: {
            mode: 'index',
            intersect: false,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            titleColor: '#fff',
            bodyColor: '#fff',
            borderColor: this.colors.primary,
            borderWidth: 1,
            cornerRadius: 6,
            displayColors: false,
            callbacks: {
              title: (tooltipItems) => {
                return this.formatTooltipTime(tooltipItems[0].label);
              },
              label: (context) => {
                return this.formatTooltipValue(context.dataset.label, context.parsed.y);
              }
            }
          }
        },
        scales: {
          x: {
            display: true,
            grid: {
              color: 'rgba(0, 0, 0, 0.1)',
              drawBorder: false
            },
            ticks: {
              maxTicksLimit: 10,
              callback: (value, index, values) => {
                const label = this.charts.main.data.labels[index];
                return this.formatAxisTime(label);
              }
            }
          },
          y: {
            display: true,
            beginAtZero: true,
            grid: {
              color: 'rgba(0, 0, 0, 0.1)',
              drawBorder: false
            },
            ticks: {
              callback: (value) => {
                return this.formatAxisValue(this.currentChart, value);
              }
            }
          }
        },
        interaction: {
          mode: 'nearest',
          axis: 'x',
          intersect: false
        },
        elements: {
          point: {
            hoverBackgroundColor: '#fff',
            hoverBorderWidth: 2
          }
        }
      }
    });
  }
  
  initDistributionChart() {
    const ctx = document.getElementById('distribution-chart');
    if (!ctx) return;
    
    this.charts.distribution = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['Successful', 'Failed', 'Timeout'],
        datasets: [{
          data: [0, 0, 0],
          backgroundColor: [
            this.colors.success,
            this.colors.danger,
            this.colors.warning
          ],
          borderWidth: 0,
          hoverBorderWidth: 2,
          hoverBorderColor: '#fff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '60%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              padding: 20,
              usePointStyle: true,
              font: {
                size: 12
              }
            }
          },
          tooltip: {
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            titleColor: '#fff',
            bodyColor: '#fff',
            borderColor: this.colors.primary,
            borderWidth: 1,
            cornerRadius: 6,
            displayColors: true,
            callbacks: {
              label: (context) => {
                const label = context.label;
                const value = context.parsed;
                const total = context.dataset.data.reduce((a, b) => a + b, 0);
                const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : '0';
                return `${label}: ${value} (${percentage}%)`;
              }
            }
          }
        }
      }
    });
  }
  
  createGradients(ctx) {
    const canvas = ctx.getContext('2d');
    
    // Primary gradient
    this.gradients.primary = canvas.createLinearGradient(0, 0, 0, 300);
    this.gradients.primary.addColorStop(0, 'rgba(52, 152, 219, 0.3)');
    this.gradients.primary.addColorStop(1, 'rgba(52, 152, 219, 0.05)');
    
    // Success gradient
    this.gradients.success = canvas.createLinearGradient(0, 0, 0, 300);
    this.gradients.success.addColorStop(0, 'rgba(46, 204, 113, 0.3)');
    this.gradients.success.addColorStop(1, 'rgba(46, 204, 113, 0.05)');
    
    // Warning gradient
    this.gradients.warning = canvas.createLinearGradient(0, 0, 0, 300);
    this.gradients.warning.addColorStop(0, 'rgba(243, 156, 18, 0.3)');
    this.gradients.warning.addColorStop(1, 'rgba(243, 156, 18, 0.05)');
    
    // Danger gradient
    this.gradients.danger = canvas.createLinearGradient(0, 0, 0, 300);
    this.gradients.danger.addColorStop(0, 'rgba(231, 76, 60, 0.3)');
    this.gradients.danger.addColorStop(1, 'rgba(231, 76, 60, 0.05)');
  }
  
  setupChartControls() {
    const chartButtons = document.querySelectorAll('.chart-btn');
    chartButtons.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        
        // Update active button
        chartButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        
        // Switch chart type
        const chartType = btn.dataset.chart;
        this.switchChart(chartType);
      });
    });
  }
  
  switchChart(chartType) {
    this.currentChart = chartType;
    
    if (!this.charts.main) return;
    
    const dataset = this.charts.main.data.datasets[0];
    
    switch (chartType) {
      case 'requests':
        dataset.label = 'Requests';
        dataset.borderColor = this.colors.primary;
        dataset.backgroundColor = this.gradients.primary;
        break;
        
      case 'response-times':
        dataset.label = 'Response Time (ms)';
        dataset.borderColor = this.colors.info;
        dataset.backgroundColor = this.gradients.primary;
        break;
        
      case 'errors':
        dataset.label = 'Errors';
        dataset.borderColor = this.colors.danger;
        dataset.backgroundColor = this.gradients.danger;
        break;
    }
    
    this.charts.main.update('none');
  }
  
  updateCharts(data) {
    this.updateMainChart(data);
    this.updateDistributionChart(data);
  }
  
  updateMainChart(data) {
    if (!this.charts.main || !data.timeSeries) return;
    
    const timeSeries = data.timeSeries[this.currentChart];
    if (!timeSeries) return;
    
    const labels = timeSeries.map(point => point.timestamp);
    const values = timeSeries.map(point => point.value);
    
    this.charts.main.data.labels = labels;
    this.charts.main.data.datasets[0].data = values;
    
    this.charts.main.update('none');
  }
  
  updateDistributionChart(data) {
    if (!this.charts.distribution || !data.distribution) return;
    
    const dist = data.distribution;
    this.charts.distribution.data.datasets[0].data = [
      dist.successful || 0,
      dist.failed || 0,
      dist.timeout || 0
    ];
    
    this.charts.distribution.update('none');
  }
  
  // Real-time data point addition
  addDataPoint(chartType, timestamp, value) {
    if (!this.charts.main || chartType !== this.currentChart) return;
    
    const maxPoints = this.getMaxDataPoints();
    
    // Add new data point
    this.charts.main.data.labels.push(timestamp);
    this.charts.main.data.datasets[0].data.push(value);
    
    // Remove old points if exceeding limit
    if (this.charts.main.data.labels.length > maxPoints) {
      this.charts.main.data.labels.shift();
      this.charts.main.data.datasets[0].data.shift();
    }
    
    this.charts.main.update('none');
  }
  
  getMaxDataPoints() {
    switch (this.timeRange) {
      case '1h': return 60; // 1 point per minute
      case '24h': return 48; // 1 point per 30 minutes
      case '7d': return 42; // 1 point per 4 hours
      case '30d': return 30; // 1 point per day
      default: return 48;
    }
  }
  
  setTimeRange(range) {
    this.timeRange = range;
    // Clear existing data when time range changes
    if (this.charts.main) {
      this.charts.main.data.labels = [];
      this.charts.main.data.datasets[0].data = [];
      this.charts.main.update('none');
    }
  }
  
  // Formatting helpers
  formatTooltipTime(timestamp) {
    const date = new Date(timestamp);
    return date.toLocaleString();
  }
  
  formatTooltipValue(label, value) {
    switch (this.currentChart) {
      case 'requests':
        return `${label}: ${value}`;
      case 'response-times':
        return `${label}: ${value}ms`;
      case 'errors':
        return `${label}: ${value}`;
      default:
        return `${label}: ${value}`;
    }
  }
  
  formatAxisTime(timestamp) {
    const date = new Date(timestamp);
    
    switch (this.timeRange) {
      case '1h':
        return date.toLocaleTimeString('en-US', { 
          hour: '2-digit', 
          minute: '2-digit' 
        });
      case '24h':
        return date.toLocaleTimeString('en-US', { 
          hour: '2-digit', 
          minute: '2-digit' 
        });
      case '7d':
        return date.toLocaleDateString('en-US', { 
          month: 'short', 
          day: 'numeric' 
        });
      case '30d':
        return date.toLocaleDateString('en-US', { 
          month: 'short', 
          day: 'numeric' 
        });
      default:
        return date.toLocaleTimeString('en-US', { 
          hour: '2-digit', 
          minute: '2-digit' 
        });
    }
  }
  
  formatAxisValue(chartType, value) {
    switch (chartType) {
      case 'requests':
        return value;
      case 'response-times':
        return `${value}ms`;
      case 'errors':
        return value;
      default:
        return value;
    }
  }
  
  // Animation helpers
  animateNumber(elementId, targetValue, duration = 1000) {
    const element = document.getElementById(elementId);
    if (!element) return;
    
    const startValue = parseInt(element.textContent) || 0;
    const difference = targetValue - startValue;
    const startTime = Date.now();
    
    const animate = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      // Easing function
      const easeOut = 1 - Math.pow(1 - progress, 3);
      const currentValue = Math.round(startValue + (difference * easeOut));
      
      element.textContent = currentValue;
      
      if (progress < 1) {
        requestAnimationFrame(animate);
      }
    };
    
    animate();
  }
  
  // Destroy charts (cleanup)
  destroy() {
    Object.values(this.charts).forEach(chart => {
      if (chart && typeof chart.destroy === 'function') {
        chart.destroy();
      }
    });
    this.charts = {};
  }
  
  // Resize handler
  resize() {
    Object.values(this.charts).forEach(chart => {
      if (chart && typeof chart.resize === 'function') {
        chart.resize();
      }
    });
  }
}

// Handle window resize
window.addEventListener('resize', () => {
  if (window.dashboardCharts) {
    window.dashboardCharts.resize();
  }
});