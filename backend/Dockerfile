FROM python:3.13-slim
WORKDIR /app
RUN useradd --system --uid 10001 traceflow
RUN install -d -m 0750 -o traceflow /app/uploads
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY manage.py ./
COPY trace_flow ./trace_flow
USER traceflow
ENV DJANGO_SETTINGS_MODULE=trace_flow.settings PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["gunicorn", "trace_flow.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "2", "--threads", "4", "--timeout", "120", "--access-logfile", "-", "--error-logfile", "-"]